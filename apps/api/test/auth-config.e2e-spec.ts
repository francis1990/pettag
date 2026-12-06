// Lote 2: secretos y configuración obligatoria. Supertest SIN base de datos
// (Prisma simulado). Todos los secretos son ficticios y de esta ejecución.
import { Global, INestApplication, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DEFAULT_DEV_CORS_ORIGIN, validateEnv } from '../src/config/env.validation';
import { PasswordHasher } from '../src/common/crypto/password-hasher';
import { UsersModule } from '../src/modules/users/users.module';
import { JWT_AUDIENCE, JWT_ISSUER } from '../src/modules/users/auth.constants';
import { PrismaService } from '../src/shared/prisma/prisma.service';

/** Origen permitido por defecto (CORS_ORIGINS sin definir): todo /auth exige Origin (M1). */
const ORIGIN = DEFAULT_DEV_CORS_ORIGIN;

const SECRET = randomBytes(48).toString('base64');
const USER_ID = randomUUID();
const SID = randomUUID();

const fakeUser = {
  id: USER_ID,
  email: 'ana@example.com',
  status: 'ACTIVE',
  createdAt: new Date(),
  deletedAt: null,
  passwordHash: 'no-usado',
};
const fakePrisma = {
  user: {
    findFirst: async () => ({ ...fakeUser }),
    findUnique: async () => ({ ...fakeUser }),
    updateMany: async () => ({ count: 1 }), // rehash si cambian los parámetros de Argon2id
  },
  userSession: {
    // El guard consulta la sesión `sid` junto con su usuario.
    findFirst: async () => ({ user: { ...fakeUser } }),
    create: async () => ({}),
  },
};

@Global()
@Module({ providers: [{ provide: PrismaService, useValue: fakePrisma }], exports: [PrismaService] })
class FakePrismaModule {}

describe('Auth y configuración (sin BD)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    process.env.DATABASE_URL = 'postgresql://u:aleatoria-9f3k@127.0.0.1:1/db';
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
        FakePrismaModule,
        UsersModule,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
    jwt = new JwtService({ secret: SECRET });
  });

  afterAll(async () => {
    await app?.close();
  });

  const me = (token: string) =>
    request(app.getHttpServer()).get('/api/v1/users/me').set('Authorization', `Bearer ${token}`);
  const good = { expiresIn: '15m', issuer: JWT_ISSUER, audience: JWT_AUDIENCE } as const;

  it('acepta un token emitido con la configuración correcta', async () => {
    await me(await jwt.signAsync({ sub: USER_ID, sid: SID }, good)).expect(200);
  });

  it('login emite HS256 con iss/aud/15m y sin email en el payload', async () => {
    fakePrisma.user.findUnique = async () => ({
      ...fakeUser,
      // hash Argon2id real de una contraseña de esta ejecución
      passwordHash: await new PasswordHasher().hash('Clave-Aleatoria-123'),
    });
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login').set('Origin', ORIGIN)
      .send({ email: 'ana@example.com', password: 'Clave-Aleatoria-123' })
      .expect(201);
    const [h, p] = (res.body.accessToken as string)
      .split('.')
      .slice(0, 2)
      .map((x) => JSON.parse(Buffer.from(x, 'base64url').toString()));
    expect(h.alg).toBe('HS256');
    expect(p).toMatchObject({ sub: USER_ID, iss: JWT_ISSUER, aud: JWT_AUDIENCE });
    expect(p.sid).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body.expiresIn).toBe(900);
    expect(res.body).not.toHaveProperty('refreshToken');
    expect(p.exp - p.iat).toBe(900);
    expect(p).not.toHaveProperty('email');
    await me(res.body.accessToken).expect(200);
  });

  it('token firmado con el literal antiguo (10 años) → 401', async () => {
    const old = new JwtService({ secret: 'development-only-secret-change-me' });
    await me(await old.signAsync({ sub: USER_ID, sid: SID, email: 'a@b.c' }, { ...good, expiresIn: '10y' })).expect(401);
  });

  it('HS512 → 401', async () => {
    await me(await jwt.signAsync({ sub: USER_ID, sid: SID }, { ...good, algorithm: 'HS512' })).expect(401);
  });

  it('sin iss/aud → 401', async () => {
    await me(await jwt.signAsync({ sub: USER_ID, sid: SID }, { expiresIn: '15m' })).expect(401);
  });

  it('sin sid (token anterior a Auth v2) → 401', async () => {
    await me(await jwt.signAsync({ sub: USER_ID }, good)).expect(401);
  });

  it('sin sub → 401 (QA F-07)', async () => {
    await me(await jwt.signAsync({ sid: SID }, good)).expect(401);
  });

  it('sub objeto → 401 (QA F-07)', async () => {
    await me(await jwt.signAsync({ sub: { not: '' }, sid: SID }, good)).expect(401);
  });

  it('sin token → 401', async () => {
    await request(app.getHttpServer()).get('/api/v1/users/me').expect(401);
  });

  it('el arranque falla sin JWT_SECRET con un mensaje claro', async () => {
    const saved = process.env.JWT_SECRET;
    delete process.env.JWT_SECRET;
    try {
      await expect(
        Test.createTestingModule({
          imports: [
            ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
          ],
        }).compile(),
      ).rejects.toThrow(/JWT_SECRET es obligatorio/);
    } finally {
      process.env.JWT_SECRET = saved;
    }
  });
});
