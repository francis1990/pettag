// Lote 5 (Auth v2): sesiones con refresh opaco rotatorio, contra PostgreSQL real.
// Se ejecuta solo con E2E_DB=1 y DATABASE_URL/JWT_SECRET apuntando a una BD DESECHABLE:
//   E2E_DB=1 npm run test:e2e
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { APP_OPTIONS, configureApp } from '../src/app.setup';
import { PasswordHasher } from '../src/common/crypto/password-hasher';
import { REFRESH_COOKIE_NAME } from '../src/modules/users/auth.constants';
import { PrismaService } from '../src/shared/prisma/prisma.service';

process.env.THROTTLE_GLOBAL_LIMIT = '100000';
process.env.THROTTLE_LOGIN_LIMIT = '100000';
process.env.THROTTLE_REGISTER_LIMIT = '100000';
process.env.THROTTLE_LOGIN_IP_LIMIT = '100000';
process.env.THROTTLE_LOGIN_EMAIL_LIMIT = '100000';
process.env.THROTTLE_SESSION_LIMIT = '100000';
const ORIGIN = 'https://app.pettag.test';

const enabled = process.env.E2E_DB === '1';
const d = enabled ? describe : describe.skip;

interface ParsedCookie {
  value: string;
  attrs: Record<string, string | true>;
  raw: string;
}

/** Cookie del refresh en un Set-Cookie (o undefined). */
function refreshCookie(res: request.Response): ParsedCookie | undefined {
  const header = res.headers['set-cookie'] as unknown as string[] | undefined;
  const raw = header?.find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
  if (!raw) return undefined;
  const [pair, ...rest] = raw.split(';').map((p) => p.trim());
  const attrs: Record<string, string | true> = {};
  for (const a of rest) {
    const i = a.indexOf('=');
    attrs[(i < 0 ? a : a.slice(0, i)).toLowerCase()] = i < 0 ? true : a.slice(i + 1);
  }
  return { value: pair.slice(REFRESH_COOKIE_NAME.length + 1), attrs, raw };
}

d('Auth v2: sesiones y refresh rotatorio (PostgreSQL real)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const hasher = new PasswordHasher();
  const api = () => request(app.getHttpServer());
  const newEmail = () => `s-${randomBytes(6).toString('hex')}@example.test`;
  const newPassword = () => `Aa1-${randomBytes(9).toString('hex')}`;
  const me = (token: string) => api().get('/api/v1/users/me').set('Authorization', `Bearer ${token}`);
  const refresh = (token?: string, origin: string | null = ORIGIN) => {
    const r = api().post('/api/v1/auth/refresh');
    if (origin !== null) r.set('Origin', origin);
    if (token !== undefined) r.set('Cookie', `${REFRESH_COOKIE_NAME}=${token}`);
    return r;
  };
  const logout = (token?: string, origin: string | null = ORIGIN) => {
    const r = api().post('/api/v1/auth/logout');
    if (origin !== null) r.set('Origin', origin);
    if (token !== undefined) r.set('Cookie', `${REFRESH_COOKIE_NAME}=${token}`);
    return r;
  };
  const sid = (accessToken: string) =>
    JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString()).sid as string;

  async function registerAndLogin() {
    const email = newEmail();
    const password = newPassword();
    await api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email, password }).expect(201);
    const res = await api().post('/api/v1/auth/login').set('Origin', ORIGIN).set('User-Agent', 'jest-e2e').send({ email, password }).expect(201);
    return { email, password, res, access: res.body.accessToken as string, rt: refreshCookie(res)!.value };
  }

  beforeAll(async () => {
    process.env.CORS_ORIGINS = ORIGIN;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication(APP_OPTIONS);
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  }, 60_000); // con caché de ts-jest fría, compilar AppModule puede superar los 5 s por defecto

  afterAll(async () => {
    await app?.close();
    await hasher.onModuleDestroy();
    delete process.env.CORS_ORIGINS;
  });

  it('login emite la cookie con HttpOnly, Secure, SameSite=Strict, Path=/api/v1/auth; el refresh no va en el cuerpo', async () => {
    const { res, rt } = await registerAndLogin();
    const c = refreshCookie(res)!;
    expect(c.attrs.httponly).toBe(true);
    expect(c.attrs.secure).toBe(true);
    expect(c.attrs.samesite).toBe('Strict');
    expect(c.attrs.path).toBe('/api/v1/auth');
    const days = (Date.parse(c.attrs.expires as string) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThanOrEqual(14);
    expect(rt).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 bytes = 256 bits
    expect(Object.keys(res.body).sort()).toEqual(['accessToken', 'expiresIn', 'user']);
    expect(res.body.expiresIn).toBe(900);
    expect(JSON.stringify(res.body)).not.toContain(rt);
    // En BD solo el SHA-256, nunca el token.
    const row = await prisma.userSession.findUnique({ where: { id: sid(res.body.accessToken) } });
    expect(row?.refreshTokenHash).toBe(createHash('sha256').update(rt).digest('hex'));
    expect(row?.familyId).toBe(row?.id);
    expect(row?.userAgent).toBe('jest-e2e');
    await me(res.body.accessToken).expect(200);
  });

  it('el registro también abre sesión (cookie + access token con sid)', async () => {
    const res = await api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: newEmail(), password: newPassword() }).expect(201);
    expect(refreshCookie(res)?.attrs.httponly).toBe(true);
    await me(res.body.accessToken).expect(200);
  });

  it('refresh rota: cookie y access token nuevos; el refresh anterior da 401', async () => {
    const { access, rt } = await registerAndLogin();
    const r1 = await refresh(rt).expect(200);
    const c1 = refreshCookie(r1)!;
    expect(r1.headers['cache-control']).toBe('no-store'); // QA N-09
    expect(c1.value).not.toBe(rt);
    expect(c1.attrs.samesite).toBe('Strict');
    expect(Object.keys(r1.body).sort()).toEqual(['accessToken', 'expiresIn', 'user']);
    expect(sid(r1.body.accessToken)).not.toBe(sid(access));
    await me(r1.body.accessToken).expect(200);
    // Misma familia, la anterior marcada como rotada y enlazada a la nueva.
    const old = await prisma.userSession.findUnique({ where: { id: sid(access) } });
    const next = await prisma.userSession.findUnique({ where: { id: sid(r1.body.accessToken) } });
    expect(old?.rotatedAt).not.toBeNull();
    expect(old?.replacedById).toBe(next?.id);
    expect(next?.familyId).toBe(old?.familyId);
    // El refresh anterior ya no vale.
    const again = await refresh(rt).expect(401);
    expect(again.body.code).toBe('INVALID_REFRESH_TOKEN');
  });

  it('reutilizar un refresh ya rotado revoca toda la familia (también el refresh y los access nuevos)', async () => {
    const { access, rt } = await registerAndLogin();
    const r1 = await refresh(rt).expect(200);
    const rt1 = refreshCookie(r1)!.value;
    const r2 = await refresh(rt1).expect(200);
    const rt2 = refreshCookie(r2)!.value;
    // El atacante (o la víctima) presenta el primero, ya rotado:
    await refresh(rt).expect(401);
    const family = await prisma.userSession.findMany({ where: { familyId: sid(access) } });
    expect(family).toHaveLength(3);
    expect(family.every((s) => s.revokedAt !== null)).toBe(true);
    await refresh(rt2).expect(401);
    await me(r2.body.accessToken).expect(401);
    await me(r1.body.accessToken).expect(401);
    await me(access).expect(401);
  });

  it('la revocación de una familia no afecta a otra sesión del mismo usuario', async () => {
    const { email, password, rt } = await registerAndLogin();
    const other = await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email, password }).expect(201);
    await logout(rt).expect(204);
    await me(other.body.accessToken).expect(200);
    await refresh(refreshCookie(other)!.value).expect(200);
  });

  it('logout revoca la sesión: el access token con ese sid da 401 y la cookie se borra', async () => {
    const { access, rt } = await registerAndLogin();
    const r1 = await refresh(rt).expect(200);
    await me(access).expect(200); // el access anterior seguía valiendo hasta su caducidad
    const out = await logout(refreshCookie(r1)!.value).expect(204);
    const cleared = refreshCookie(out)!;
    expect(cleared.value).toBe('');
    expect(Date.parse(cleared.attrs.expires as string)).toBeLessThan(Date.now());
    expect(cleared.attrs.path).toBe('/api/v1/auth');
    await me(r1.body.accessToken).expect(401);
    await me(access).expect(401); // toda la familia
    await refresh(refreshCookie(r1)!.value).expect(401);
    await logout(refreshCookie(r1)!.value).expect(204); // idempotente
    await logout().expect(204); // sin cookie
  });

  // Fechas fijadas en BD con al menos 5 s de margen respecto a los 15 s: el resultado no depende
  // de lo que tarde la petición (los bordes exactos, 14 999 ms y 15 000 ms, van en la unitaria
  // con reloj fijo).
  describe('B4 / QA N-06: gracia de 15 s (fechas controladas en BD, sin esperas)', () => {
    const familyRevoked = async (familyId: string) =>
      (await prisma.userSession.findMany({ where: { familyId } })).every((s) => s.revokedAt !== null);
    const setRotatedAt = (id: string, msAgo: number) =>
      prisma.userSession.update({ where: { id }, data: { rotatedAt: new Date(Date.now() - msAgo) } });

    it('un segundo refresh con el mismo token tras el commit del primero (0 ms, 5 ms, 100 ms, 10 s) → 401 sin revocar', async () => {
      for (const msAgo of [0, 5, 100, 10_000]) {
        const { access, rt } = await registerAndLogin();
        const winner = await refresh(rt).expect(200);
        if (msAgo > 0) await setRotatedAt(sid(access), msAgo);
        const late = await refresh(rt).expect(401);
        expect(late.body.code).toBe('INVALID_REFRESH_TOKEN');
        expect(refreshCookie(late)).toBeUndefined(); // no pisa la cookie del ganador
        expect(await familyRevoked(sid(access))).toBe(false);
        await me(winner.body.accessToken).expect(200);
        await refresh(refreshCookie(winner)!.value).expect(200);
      }
    });

    it('fuera de la gracia (rotado hace 20 s) la reutilización revoca la familia', async () => {
      const { access, rt } = await registerAndLogin();
      const winner = await refresh(rt).expect(200);
      await setRotatedAt(sid(access), 20_000);
      const reuse = await refresh(rt).expect(401);
      expect(refreshCookie(reuse)?.value).toBe(''); // aquí sí se borra la cookie
      expect(await familyRevoked(sid(access))).toBe(true);
      await me(winner.body.accessToken).expect(401);
      await refresh(refreshCookie(winner)!.value).expect(401);
    });

    it('dentro de la gracia pero con el sucesor ya usado, la reutilización revoca la familia', async () => {
      const { access, rt } = await registerAndLogin();
      const r1 = await refresh(rt).expect(200);
      const r2 = await refresh(refreshCookie(r1)!.value).expect(200); // el sucesor ya se canjeó
      await refresh(rt).expect(401); // rt se rotó hace milisegundos
      expect(await familyRevoked(sid(access))).toBe(true);
      await me(r2.body.accessToken).expect(401);
    });

    it('de tres refresh concurrentes con el mismo token gana uno y la familia sigue viva (8 rondas)', async () => {
      for (let round = 0; round < 8; round++) {
        const { access, rt } = await registerAndLogin();
        const results = await Promise.all([refresh(rt), refresh(rt), refresh(rt)]);
        const ok = results.filter((r) => r.status === 200);
        expect(ok).toHaveLength(1);
        expect(results.filter((r) => r.status === 401)).toHaveLength(2);
        expect(await familyRevoked(sid(access))).toBe(false);
        await me(ok[0].body.accessToken).expect(200);
        await refresh(refreshCookie(ok[0])!.value).expect(200);
      }
    });
  });

  it('CSRF: /auth/refresh y /auth/logout exigen Origin de CORS_ORIGINS', async () => {
    const { access, rt } = await registerAndLogin();
    for (const origin of [null, 'https://evil.example', 'null', `${ORIGIN}/`, ORIGIN.toUpperCase()]) {
      const r = await refresh(rt, origin).expect(403);
      expect(r.body.code).toBe('ORIGIN_NOT_ALLOWED');
      await logout(rt, origin).expect(403);
    }
    // Nada de lo anterior consumió ni revocó la sesión.
    await me(access).expect(200);
    await refresh(rt).expect(200);
  });

  it('refresh sin cookie, con cookie mal formada o desconocida → 401', async () => {
    await refresh().expect(401);
    await refresh('corto').expect(401);
    await refresh(randomBytes(32).toString('base64url')).expect(401);
  });

  it('B1: la familia caduca a los 30 días del login aunque se rote (min(now+14 d, inicio+30 d))', async () => {
    const DAY = 86_400_000;
    const { access, rt } = await registerAndLogin();
    const familyId = sid(access);
    // El login fue hace 20 días (fecha controlada en la fila raíz): el refresh nuevo vence a los 30.
    const start = new Date(Date.now() - 20 * DAY);
    await prisma.userSession.update({ where: { id: familyId }, data: { createdAt: start } });
    const r1 = await refresh(rt).expect(200);
    const next = await prisma.userSession.findUnique({ where: { id: sid(r1.body.accessToken) } });
    expect(next?.expiresAt.getTime()).toBe(start.getTime() + 30 * DAY);
    const cookieExpires = Date.parse(refreshCookie(r1)!.attrs.expires as string);
    expect(Math.abs(cookieExpires - (start.getTime() + 30 * DAY))).toBeLessThan(1000); // Expires va en segundos
    // Un login reciente sigue con los 14 días deslizantes.
    const fresh = await registerAndLogin();
    const r2 = await refresh(fresh.rt).expect(200);
    const days = (Date.parse(refreshCookie(r2)!.attrs.expires as string) - Date.now()) / DAY;
    expect(days).toBeGreaterThan(13.9);
    // Pasados los 30 días desde el login, el refresh vigente ya no rota (aunque su fila no venza aún).
    await prisma.userSession.update({ where: { id: familyId }, data: { createdAt: new Date(Date.now() - 30 * DAY - 1000) } });
    await prisma.userSession.update({ where: { id: next!.id }, data: { expiresAt: new Date(Date.now() + DAY) } });
    const late = await refresh(refreshCookie(r1)!.value).expect(401);
    expect(late.body.code).toBe('INVALID_REFRESH_TOKEN');
    expect(refreshCookie(late)?.value).toBe(''); // cookie borrada
    expect(await prisma.userSession.count({ where: { familyId } })).toBe(2); // no se creó otra fila
  });

  it('refresh caducado → 401; usuario deshabilitado → 401 y familia revocada', async () => {
    const a = await registerAndLogin();
    await prisma.userSession.update({ where: { id: sid(a.access) }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await refresh(a.rt).expect(401);
    await me(a.access).expect(401); // el guard también mira expiresAt

    const b = await registerAndLogin();
    await prisma.user.update({ where: { email: b.email }, data: { status: 'DISABLED' } });
    await refresh(b.rt).expect(401);
    const row = await prisma.userSession.findUnique({ where: { id: sid(b.access) } });
    expect(row?.revokedAt).not.toBeNull();
  });

  it('un usuario con hash bcrypt heredado entra y queda con $argon2id$', async () => {
    const email = newEmail();
    const password = newPassword();
    await prisma.user.create({
      data: { email, passwordHash: await hasher.legacyBcryptHash(password, 10), status: 'ACTIVE' },
    });
    await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email, password: 'Incorrecta-123456' }).expect(401);
    expect((await prisma.user.findUnique({ where: { email } }))?.passwordHash).toMatch(/^\$2[aby]\$/);
    const res = await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email, password }).expect(201);
    await me(res.body.accessToken).expect(200);
    const after = (await prisma.user.findUnique({ where: { email } }))!.passwordHash;
    expect(after).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email, password }).expect(201);
    await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email, password: 'Incorrecta-123456' }).expect(401);
  });

  it('S8: cuenta bcrypt creada con más de 72 bytes entra con la contraseña completa y NO se rehashea', async () => {
    const email = newEmail();
    const password = `Aa1-${'ñ'.repeat(40)}`; // 84 bytes: bcrypt solo usó los primeros 72
    const legacy = await hasher.legacyBcryptHash(password, 10);
    await prisma.user.create({ data: { email, passwordHash: legacy, status: 'ACTIVE' } });
    const res = await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email, password }).expect(201);
    await me(res.body.accessToken).expect(200);
    // Sigue en bcrypt: rehashear fijaría la variante tecleada después del byte 72.
    expect((await prisma.user.findUnique({ where: { email } }))!.passwordHash).toBe(legacy);
    await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email, password: 'Incorrecta-123456' }).expect(401);
  });

  it('B3: con los 72 primeros bytes de una contraseña bcrypt más larga entra, pero no se rehashea', async () => {
    const email = newEmail();
    const password = `Aa1-${'x'.repeat(96)}`; // 100 bytes
    const legacy = await hasher.legacyBcryptHash(password, 10);
    await prisma.user.create({ data: { email, passwordHash: legacy, status: 'ACTIVE' } });
    const prefix = password.slice(0, 72);
    await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email, password: prefix }).expect(201);
    expect((await prisma.user.findUnique({ where: { email } }))!.passwordHash).toBe(legacy);
    // La contraseña completa (la del gestor del usuario) sigue entrando.
    await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email, password }).expect(201);
  });

  it('access token de otro usuario con sid ajeno → 401 (sid y sub deben casar)', async () => {
    const a = await registerAndLogin();
    const b = await registerAndLogin();
    const { JwtService } = await import('@nestjs/jwt');
    const { JWT_AUDIENCE, JWT_ISSUER } = await import('../src/modules/users/auth.constants');
    const jwt = new JwtService({ secret: process.env.JWT_SECRET });
    const subA = JSON.parse(Buffer.from(a.access.split('.')[1], 'base64url').toString()).sub;
    const forged = await jwt.signAsync(
      { sub: subA, sid: sid(b.access) },
      { expiresIn: '15m', issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
    );
    await me(forged).expect(401);
  });
});
