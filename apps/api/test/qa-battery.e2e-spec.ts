// Lote 3: batería de QA (informe pet_tag-e2b18a6) llevada a Supertest contra PostgreSQL real.
// Se ejecuta solo con E2E_DB=1 y DATABASE_URL/JWT_SECRET apuntando a una BD DESECHABLE:
//   E2E_DB=1 npm run test:e2e
// Invariante global: ninguna respuesta de la batería es 5xx.
import { INestApplication, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { APP_OPTIONS, configureApp } from '../src/app.setup';
import { DEFAULT_DEV_CORS_ORIGIN } from '../src/config/env.validation';
import { JWT_AUDIENCE, JWT_ISSUER } from '../src/modules/users/auth.constants';
import { PrismaService } from '../src/shared/prisma/prisma.service';

/** Origen permitido por defecto (CORS_ORIGINS sin definir): todo /auth exige Origin (M1). */
const ORIGIN = DEFAULT_DEV_CORS_ORIGIN;

// La batería hace cientos de peticiones desde una sola IP: se suben los límites del throttler
// (el comportamiento de rate limit se prueba en throttling.e2e-spec.ts con los límites reales).
process.env.THROTTLE_GLOBAL_LIMIT = '100000';
process.env.THROTTLE_LOGIN_LIMIT = '100000';
process.env.THROTTLE_REGISTER_LIMIT = '100000';
process.env.THROTTLE_LOGIN_IP_LIMIT = '100000';
process.env.THROTTLE_LOGIN_EMAIL_LIMIT = '100000';
process.env.THROTTLE_SESSION_LIMIT = '100000';

const enabled = process.env.E2E_DB === '1';
const d = enabled ? describe : describe.skip;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

d('Batería QA (PostgreSQL real)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwt: JwtService;
  const statuses: { id: string; status: number }[] = [];

  const newPassword = () => `Aa1-${randomBytes(9).toString('hex')}`;
  const newEmail = () => `qa-${randomBytes(6).toString('hex')}@example.test`;
  const api = () => request(app.getHttpServer());
  const record = (id: string, status: number) => statuses.push({ id, status });

  async function register(email = newEmail(), password = newPassword()) {
    const res = await api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email, password });
    record('register', res.status);
    expect(res.status).toBe(201);
    return { email, password, id: res.body.user.id as string, token: res.body.accessToken as string };
  }
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const validPet = (over: Record<string, unknown> = {}) => ({
    name: 'Rex',
    species: 'dog',
    sex: 'MALE',
    ...over,
  });
  async function call(id: string, req: request.Test, expected: number) {
    const res = await req;
    record(id, res.status);
    expect({ id, status: res.status }).toEqual({ id, status: expected });
    return res;
  }
  const forge = (payload: object, opts: object = {}) =>
    jwt.signAsync(payload, { expiresIn: '15m', issuer: JWT_ISSUER, audience: JWT_AUDIENCE, ...opts });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication(APP_OPTIONS);
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    jwt = new JwtService({ secret: process.env.JWT_SECRET });
  });

  afterAll(async () => {
    await app?.close();
    const fives = statuses.filter((s) => s.status >= 500);
    expect(fives).toEqual([]); // ningún 500 en toda la batería
  });

  describe('Formato de error estándar (spec §7)', () => {
    it('401, 404 y 400 llevan code, message, requestId UUID y details; sin trazas', async () => {
      const cases: [() => request.Test, number][] = [
        [() => api().get('/api/v1/users/me'), 401],
        [() => api().get('/api/v1/no-existe'), 404],
        [() => api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: 'x' }), 400],
      ];
      for (const [req, status] of cases) {
        const res = await call('fmt', req(), status);
        expect(Object.keys(res.body).sort()).toEqual(['code', 'details', 'message', 'requestId']);
        expect(typeof res.body.code).toBe('string');
        expect(typeof res.body.message).toBe('string');
        expect(res.body.requestId).toMatch(UUID_RE);
        expect(res.headers['x-request-id']).toBe(res.body.requestId);
        expect(JSON.stringify(res.body)).not.toMatch(/node_modules|\sat\s.*\.ts|prisma|SELECT/i);
      }
    });
  });

  describe('Registro', () => {
    it('REG-24: 8 registros paralelos del mismo email → 1×201 y 7×409, ningún 500', async () => {
      const email = newEmail();
      const password = newPassword();
      const results = await Promise.all(
        Array.from({ length: 8 }, () => api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email, password })),
      );
      results.forEach((r) => record('REG-24', r.status));
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(7);
      expect(await prisma.user.count({ where: { email } })).toBe(1);
    });

    it('REG-03/04: duplicado exacto o en mayúsculas → 409', async () => {
      const u = await register();
      await call('REG-03', api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: u.email, password: newPassword() }), 409);
      await call('REG-04', api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: u.email.toUpperCase(), password: newPassword() }), 409);
    });

    it('NUL en email o contraseña → 400', async () => {
      await call('REG-NUL-a', api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: 'a\u0000@example.test', password: newPassword() }), 400);
      await call('REG-NUL-b', api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: newEmail(), password: `${newPassword()}\u0000` }), 400);
      await call('LOG-NUL', api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: newEmail(), password: 'a\u0000b' }), 400);
    });

    it('REG-15/16/19/34-36: JSON roto, text/plain, mass assignment, cuerpo enorme', async () => {
      await call('REG-15', api().post('/api/v1/auth/register').set('Origin', ORIGIN).set('Content-Type', 'application/json').send('{"email":'), 400);
      await call('REG-16', api().post('/api/v1/auth/register').set('Origin', ORIGIN).set('Content-Type', 'text/plain').send('hola'), 415);
      await call('REG-19', api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: newEmail(), password: newPassword(), role: 'ADMIN', status: 'ACTIVE' }), 400);
      await call('VAL-36', api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: newEmail(), password: newPassword(), x: 'a'.repeat(2_000_000) }), 413);
    });
  });

  describe('Token válido de un usuario que ya no puede operar (F-01, F-02, F-07)', () => {
    it('ME-14: sub UUID inexistente → 401 en /users/me, /pets y POST /pets', async () => {
      const t = await forge({ sub: randomUUID() });
      await call('ME-14', api().get('/api/v1/users/me').set(auth(t)), 401);
      await call('ME-23', api().get('/api/v1/pets').set(auth(t)), 401);
      await call('ME-24', api().post('/api/v1/pets').set(auth(t)).send(validPet()), 401);
    });

    it('ME-15/16/17: sin sub, sub objeto, sub no UUID → 401', async () => {
      await call('ME-15', api().get('/api/v1/users/me').set(auth(await forge({}))), 401);
      await call('ME-16', api().get('/api/v1/users/me').set(auth(await forge({ sub: { not: '' } }))), 401);
      await call('ME-17', api().get('/api/v1/pets').set(auth(await forge({ sub: { not: '' } }))), 401);
      await call('ME-17b', api().get('/api/v1/pets').set(auth(await forge({ sub: 'no-uuid' }))), 401);
    });

    it('ME-18/19/19b: usuario con deletedAt → 401 inmediato (no crea mascotas)', async () => {
      const u = await register();
      await call('ME-01', api().get('/api/v1/users/me').set(auth(u.token)), 200);
      await prisma.user.update({ where: { id: u.id }, data: { deletedAt: new Date() } });
      await call('ME-18', api().get('/api/v1/users/me').set(auth(u.token)), 401);
      await call('ME-19', api().get('/api/v1/pets').set(auth(u.token)), 401);
      await call('ME-19b', api().post('/api/v1/pets').set(auth(u.token)).send(validPet({ name: 'Zombie' })), 401);
      expect(await prisma.pet.count({ where: { ownerId: u.id } })).toBe(0);
    });

    it('ME-20/20b: usuario DISABLED → 401 inmediato', async () => {
      const u = await register();
      await prisma.user.update({ where: { id: u.id }, data: { status: 'DISABLED' } });
      await call('ME-20', api().get('/api/v1/users/me').set(auth(u.token)), 401);
      await call('ME-20b', api().get('/api/v1/pets').set(auth(u.token)), 401);
    });

    it('ME-22/23/24: usuario borrado físicamente → 401 (POST /pets no da 500)', async () => {
      const u = await register();
      await prisma.user.delete({ where: { id: u.id } });
      await call('ME-22', api().get('/api/v1/users/me').set(auth(u.token)), 401);
      await call('ME-23', api().get('/api/v1/pets').set(auth(u.token)), 401);
      await call('ME-24', api().post('/api/v1/pets').set(auth(u.token)).send(validPet()), 401);
    });

    it('/users/me devuelve solo id, email, status y createdAt', async () => {
      const u = await register();
      const res = await call('ME-01b', api().get('/api/v1/users/me').set(auth(u.token)), 200);
      expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'email', 'id', 'status']);
    });
  });

  describe('Mascotas: validación y estados', () => {
    let u: Awaited<ReturnType<typeof register>>;
    beforeAll(async () => {
      u = await register();
    });
    const post = (body: unknown) => api().post('/api/v1/pets').set(auth(u.token)).send(body as object);

    it('alta correcta crea mascota, perfil público y estado de pérdida', async () => {
      const res = await call('PET-07', post(validPet({ name: '  Rex  ' })), 201);
      expect(res.body.name).toBe('Rex');
      expect(res.body.ownerId).toBe(u.id);
      expect(res.body.publicProfile.petId).toBe(res.body.id);
      expect(res.body.lostStatus.status).toBe('SAFE');
    });

    it('Auth v2/D9: el perfil público nace vacío e inactivo (no copia datos de la mascota)', async () => {
      const res = await call('PET-PUB', post(validPet({ name: 'Toby', breed: 'beagle' })), 201);
      expect(res.body.publicProfile).toMatchObject({
        isActive: false,
        publicName: null,
        publicSpecies: null,
        publicBreed: null,
        publicDescription: null,
      });
      const row = await prisma.petPublicProfile.findUnique({ where: { petId: res.body.id } });
      expect(row).toMatchObject({ isActive: false, publicName: null, publicSpecies: null });
    });

    it('el alta es atómica: si falla la 3.ª escritura no queda mascota (rollback)', async () => {
      const before = await prisma.pet.count({ where: { ownerId: u.id } });
      const original = prisma.$transaction.bind(prisma) as (fn: (tx: unknown) => unknown) => unknown;
      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const spy = jest.spyOn(prisma, '$transaction').mockImplementation(((fn: (tx: object) => unknown) =>
        original((tx) =>
          fn(
            new Proxy(tx as object, {
              get: (t, p) =>
                p === 'lostStatusRecord'
                  ? { create: () => Promise.reject(new Error('boom-secreto-nombre-privado')) }
                  : (t as Record<string | symbol, unknown>)[p],
            }),
          ),
        )) as never);
      try {
        const res = await post(validPet({ name: 'Fantasma' }));
        expect(res.status).toBe(500); // fallo forzado a propósito: no cuenta para el invariante
        expect(res.body.code).toBe('INTERNAL_ERROR');
        expect(JSON.stringify(res.body)).not.toContain('boom-secreto');
        // el log no vuelca el mensaje del error ni datos
        const logged = errorSpy.mock.calls.map((c) => String(c[0])).join('\n');
        expect(logged).toContain(`requestId=${res.body.requestId}`);
        expect(logged).not.toContain('boom-secreto');
        expect(logged).not.toContain('Fantasma');
      } finally {
        spy.mockRestore();
        errorSpy.mockRestore();
      }
      expect(await prisma.pet.count({ where: { ownerId: u.id } })).toBe(before);
    });

    it('VAL-04/05/32: name y species vacíos o solo espacios → 400', async () => {
      await call('VAL-04', post(validPet({ name: '' })), 400);
      await call('VAL-05', post(validPet({ name: '     ' })), 400);
      await call('VAL-32', post(validPet({ species: '' })), 400);
      await call('VAL-32b', post(validPet({ species: '   ' })), 400);
    });

    it('VAL-11..13: tipos erróneos en name', async () => {
      await call('VAL-11', post(validPet({ name: 5 })), 400);
      await call('VAL-12', post(validPet({ name: null })), 400);
      await call('VAL-13', post(validPet({ name: ['a'] })), 400);
    });

    it('VAL-15: NUL en cualquier texto → 400', async () => {
      await call('VAL-15', post(validPet({ name: 'a\u0000b' })), 400);
      await call('VAL-15b', post(validPet({ description: 'x\u0000' })), 400);
      await call('VAL-15c', post(validPet({ breed: '\u0000' })), 400);
    });

    it('VAL-16..23: weightKg en rango', async () => {
      await call('VAL-16', post(validPet({ weightKg: -1 })), 400);
      await call('VAL-17', post(validPet({ weightKg: '5' })), 400);
      await call('VAL-18', post(validPet({ weightKg: 9999.99 })), 201);
      await call('VAL-19', post(validPet({ weightKg: 10000 })), 400);
      await call('VAL-20', post(validPet({ weightKg: 1e20 })), 400);
      await call('VAL-22', post(validPet({ weightKg: 0 })), 201);
      await call('VAL-23', post(validPet({ weightKg: null })), 201);
    });

    it('VAL-24..30: birthDate real, no futura, >= 1900', async () => {
      await call('VAL-24', post(validPet({ birthDate: 'ayer' })), 400);
      await call('VAL-25', post(validPet({ birthDate: '2020-02-30' })), 400);
      await call('VAL-25b', post(validPet({ birthDate: '2020-02-30T10:00:00Z' })), 400);
      await call('VAL-26', post(validPet({ birthDate: '2999-01-01' })), 400);
      await call('VAL-28', post(validPet({ birthDate: '0001-01-01' })), 400);
      await call('VAL-28b', post(validPet({ birthDate: '1899-12-31' })), 400);
      await call('VAL-29', post(validPet({ birthDate: '+275760-09-13T00:00:00.000Z' })), 400);
      await call('VAL-30', post(validPet({ birthDate: 20200101 })), 400);
      await call('VAL-27', post(validPet({ birthDate: '2020-02-29T10:30:00.000Z' })), 201);
      await call('VAL-27b', post(validPet({ birthDate: '2019-05-17' })), 201);
    });

    it('VAL-06..10: límites de longitud', async () => {
      await call('VAL-06', post(validPet({ name: 'a'.repeat(100) })), 201);
      await call('VAL-07', post(validPet({ name: 'a'.repeat(101) })), 400);
      await call('VAL-09', post(validPet({ description: 'a'.repeat(2000) })), 201);
      await call('VAL-08', post(validPet({ description: 'a'.repeat(2001) })), 400);
      await call('VAL-10', post(validPet({ physicalCharacteristics: 'a'.repeat(1001) })), 400);
    });

    it('VAL-31 y MA-C: breed null / color vacío → null; mass assignment → 400', async () => {
      const res = await call('VAL-31', post(validPet({ breed: null, color: '' })), 201);
      expect(res.body.breed).toBeNull();
      expect(res.body.color).toBeNull();
      for (const k of ['ownerId', 'id', 'deletedAt', 'publicProfile', 'role']) {
        await call(`MA-C-${k}`, post(validPet({ [k]: 'x' })), 400);
      }
    });

    it('VAL-14: Unicode/HTML se guarda tal cual', async () => {
      const name = '<b>Peludo 🐶 ñandú</b>';
      const res = await call('VAL-14', post(validPet({ name })), 201);
      expect(res.body.name).toBe(name);
    });

    it('PET-13..19: :petId debe ser UUID (400) y el inexistente 404', async () => {
      const h = auth(u.token);
      await call('PET-13', api().get(`/api/v1/pets/${randomUUID()}`).set(h), 404);
      await call('PET-17', api().delete(`/api/v1/pets/${randomUUID()}`).set(h), 404);
      await call('PET-14', api().get('/api/v1/pets/no-es-uuid').set(h), 400);
      await call('PET-16', api().patch('/api/v1/pets/%00').set(h).send({ name: 'x' }), 400);
      await call('PET-18', api().get("/api/v1/pets/1'%20OR%20'1'='1").set(h), 400);
      await call('PET-19', api().get(`/api/v1/pets/${'a'.repeat(5000)}`).set(h), 400);
      await call('PET-19b', api().delete('/api/v1/pets/%00').set(h), 400);
    });

    it('PET-NF: 404 con code PET_NOT_FOUND', async () => {
      const res = await call('PET-NF', api().get(`/api/v1/pets/${randomUUID()}`).set(auth(u.token)), 404);
      expect(res.body.code).toBe('PET_NOT_FOUND');
    });
  });

  describe('PATCH (UPD-*) y vaciado de opcionales (F-09)', () => {
    let u: Awaited<ReturnType<typeof register>>;
    let petId: string;
    beforeAll(async () => {
      u = await register();
      const res = await api()
        .post('/api/v1/pets')
        .set(auth(u.token))
        .send(validPet({ breed: 'Mestizo', birthDate: '2020-01-01', weightKg: 12.5, color: 'negro', description: 'd' }));
      petId = res.body.id;
    });
    const patch = (body: unknown) =>
      api().patch(`/api/v1/pets/${petId}`).set(auth(u.token)).send(body as object);

    it('UPD-01/02: name o species vacíos, null o tipo erróneo → 400', async () => {
      await call('UPD-01', patch({ name: '' }), 400);
      await call('UPD-01b', patch({ name: '   ' }), 400);
      await call('UPD-01c', patch({ name: null }), 400);
      await call('UPD-01d', patch({ species: null }), 400);
      await call('UPD-01e', patch({ sex: null }), 400);
      await call('UPD-06', patch({ sex: 'otro' }), 400);
    });

    it('UPD-03/04/05: null vacía breed, birthDate y weightKg', async () => {
      const res = await call('UPD-03', patch({ breed: null, birthDate: null, weightKg: null }), 200);
      expect(res.body.breed).toBeNull();
      expect(res.body.birthDate).toBeNull();
      expect(res.body.weightKg).toBeNull();
      expect(res.body.publicProfile.publicBreed).toBeNull();
    });

    it('UPD-02: cadena vacía también vacía el opcional (consistente con el alta)', async () => {
      const res = await call('UPD-02', patch({ color: '', description: '   ' }), 200);
      expect(res.body.color).toBeNull();
      expect(res.body.description).toBeNull();
    });

    it('PATCH {} → 200 sin cambios; weightKg 10000, NUL y birthDate inválida → 400', async () => {
      const res = await call('PET-12', patch({}), 200);
      expect(res.body.name).toBe('Rex');
      await call('UPD-W', patch({ weightKg: 10000 }), 400);
      await call('UPD-NUL', patch({ name: 'a\u0000' }), 400);
      await call('UPD-D', patch({ birthDate: '2020-02-30' }), 400);
      await call('UPD-D2', patch({ birthDate: '2999-01-01' }), 400);
    });

    it('PATCH name/species recortados; el perfil público NO se sincroniza (privado por defecto); mass assignment → 400', async () => {
      const res = await call('UPD-07', patch({ name: '  Max ', species: ' cat ' }), 200);
      expect(res.body.name).toBe('Max');
      expect(res.body.publicProfile.publicName).toBeNull();
      expect(res.body.publicProfile.publicSpecies).toBeNull();
      expect(res.body.publicProfile.isActive).toBe(false);
      await call('MA-U', patch({ ownerId: randomUUID() }), 400);
    });

    it('DEL-01..06: borrado lógico, segundo borrado 404, PATCH posterior 404', async () => {
      await call('DEL-01', api().delete(`/api/v1/pets/${petId}`).set(auth(u.token)), 200);
      await call('DEL-02', api().delete(`/api/v1/pets/${petId}`).set(auth(u.token)), 404);
      await call('DEL-03', api().get(`/api/v1/pets/${petId}`).set(auth(u.token)), 404);
      await call('DEL-04', patch({ name: 'x' }), 404);
    });
  });

  describe('Hallazgos de QA sobre lotes 1-3 (N-01..N-04)', () => {
    let u: Awaited<ReturnType<typeof register>>;
    let petId: string;
    beforeAll(async () => {
      u = await register();
      const res = await api()
        .post('/api/v1/pets')
        .set(auth(u.token))
        .send(validPet({ birthDate: '2020-01-01', weightKg: 12.5, color: 'negro' }));
      petId = res.body.id;
    });
    const patch = (body: unknown) =>
      api().patch(`/api/v1/pets/${petId}`).set(auth(u.token)).send(body as object);

    it('N-01: "" (o solo espacios) en birthDate y weightKg vacía el campo, como null', async () => {
      const res = await call('N-01', patch({ birthDate: '', weightKg: '' }), 200);
      expect(res.body.birthDate).toBeNull();
      expect(res.body.weightKg).toBeNull();
      await patch({ birthDate: '2020-01-01', weightKg: 3 }).expect(200);
      const res2 = await call('N-01b', patch({ birthDate: '  ', weightKg: '  ' }), 200);
      expect(res2.body.birthDate).toBeNull();
      expect(res2.body.weightKg).toBeNull();
    });

    it('N-01: los valores inválidos siguen dando 400 (no se cuela basura como vacío)', async () => {
      await call('N-01c', patch({ weightKg: 'abc' }), 400);
      await call('N-01d', patch({ birthDate: 'no-es-fecha' }), 400);
      await call('N-01e', patch({ weightKg: [] }), 400);
    });

    it('N-01: en el alta "" en birthDate/weightKg sigue siendo 400 (F-08); solo PATCH vacía', async () => {
      await call('N-01f', api().post('/api/v1/pets').set(auth(u.token)).send(validPet({ birthDate: '' })), 400);
      await call('N-01g', api().post('/api/v1/pets').set(auth(u.token)).send(validPet({ weightKg: '' })), 400);
    });

    it('N-02: surrogates sueltos y controles → 400 en alta y PATCH; \n, \t, emoji y ñ pasan', async () => {
      for (const [id, bad] of [
        ['lone-high', 'a\ud800'],
        ['lone-low', '\udc00b'],
        ['high-high', '\ud83d\ud83d'],
        ['ctl-01', 'a\u0001'],
        ['ctl-1f', 'a\u001f'],
        ['ctl-7f', 'a\u007f'],
        ['ctl-c1', 'a\u0085'],
        ['ctl-cr', 'a\r'],
        ['ctl-esc', 'a\u001b[31m'],
      ] as const) {
        await call(`N-02-${id}`, api().post('/api/v1/pets').set(auth(u.token)).send(validPet({ name: bad })), 400);
        await call(`N-02-${id}-p`, patch({ description: bad }), 400);
      }
      await call('N-02-key', api().post('/api/v1/pets').set(auth(u.token)).send({ ...validPet(), ['a\u0001']: 1 }), 400);
      const ok = await call(
        'N-02-ok',
        patch({ description: 'línea 1\n\tlínea 2 🐶 ñ', name: 'Ñandú 🦤' }),
        200,
      );
      expect(ok.body.description).toBe('línea 1\n\tlínea 2 🐶 ñ');
      expect(ok.body.name).toBe('Ñandú 🦤');
    });

    it('N-02: también en registro y login (email/contraseña)', async () => {
      await call('N-02-reg', api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: newEmail(), password: `${newPassword()}\u0007` }), 400);
      await call('N-02-log', api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: newEmail(), password: 'a\ud800b' }), 400);
    });

    it('N-03: NUL, control o surrogate suelto en la query string → 400 (en cualquier ruta)', async () => {
      await call('N-03', api().get('/api/v1/pets?x=%00').set(auth(u.token)), 400);
      await call('N-03b', api().get('/api/v1/pets?a%00b=1').set(auth(u.token)), 400);
      await call('N-03c', api().get('/api/v1/pets?x=%01').set(auth(u.token)), 400);
      await call('N-03d', api().get('/api/v1/health?x=%00'), 400);
      await call('N-03e', api().get('/api/v1/pets?x[y]=%00').set(auth(u.token)), 400);
      await call('N-03ok', api().get('/api/v1/pets?x=hola%20%F0%9F%90%B6').set(auth(u.token)), 200);
    });

    it('N-B: parámetro mal codificado y UUID inválido → 400 con mensaje fijo / propio, sin eco', async () => {
      const bad = await call('N-B-param', api().get('/api/v1/pets/%E0%A4%A').set(auth(u.token)), 400);
      expect(bad.body.message).toBe('Solicitud mal formada.');
      const uuid = await call('N-B-uuid', api().get('/api/v1/pets/no-es-uuid').set(auth(u.token)), 400);
      expect(uuid.body.code).toBe('INVALID_UUID');
      expect(JSON.stringify(uuid.body)).not.toContain('no-es-uuid');
    });

    it('N-04: un UUID en mayúsculas se normaliza a minúsculas (200), no 404', async () => {
      const upper = petId.toUpperCase();
      expect(upper).not.toBe(petId);
      await call('N-04-get', api().get(`/api/v1/pets/${upper}`).set(auth(u.token)), 200);
      const res = await call('N-04-patch', api().patch(`/api/v1/pets/${upper}`).set(auth(u.token)).send({ color: 'gris' }), 200);
      expect(res.body.id).toBe(petId);
      await call('N-04-bad', api().get('/api/v1/pets/ZZZZ').set(auth(u.token)), 400);
      await call('N-04-del', api().delete(`/api/v1/pets/${upper}`).set(auth(u.token)), 200);
      await call('N-04-gone', api().get(`/api/v1/pets/${petId}`).set(auth(u.token)), 404);
    });
  });

  describe('Autorización entre propietarios (AUTHZ-*)', () => {
    it('B no ve, edita ni borra la mascota de A (404) y no cambia sus datos', async () => {
      const a = await register();
      const b = await register();
      const pet = await api().post('/api/v1/pets').set(auth(a.token)).send(validPet());
      const id = pet.body.id as string;
      await call('AUTHZ-01', api().get('/api/v1/pets').set(auth(b.token)), 200);
      await call('AUTHZ-02', api().get(`/api/v1/pets/${id}`).set(auth(b.token)), 404);
      await call('AUTHZ-03', api().patch(`/api/v1/pets/${id}`).set(auth(b.token)).send({ name: 'hack' }), 404);
      await call('AUTHZ-06', api().delete(`/api/v1/pets/${id}`).set(auth(b.token)), 404);
      await call('AUTHZ-07', api().post('/api/v1/pets').set(auth(b.token)).send(validPet({ ownerId: a.id })), 400);
      const row = await prisma.pet.findUniqueOrThrow({ where: { id } });
      expect(row.name).toBe('Rex');
      expect(row.deletedAt).toBeNull();
      expect(row.ownerId).toBe(a.id);
    });
  });

  describe('Login (LOG-*)', () => {
    it('LOG-01/02/12/13: correcto, erróneo, borrado y deshabilitado', async () => {
      const u = await register();
      await call('LOG-01', api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: u.email, password: u.password }), 201);
      await call('LOG-02', api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: u.email, password: 'Incorrecta-123456' }), 401);
      await prisma.user.update({ where: { id: u.id }, data: { status: 'DISABLED' } });
      await call('LOG-13', api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: u.email, password: u.password }), 401);
    });
  });
});
