// M1 (lotes 4-5): CSRF de login y registro. Todo /auth exige Origin de CORS_ORIGINS y la API solo
// acepta cuerpos JSON. Supertest SIN base de datos (Prisma simulado); secretos ficticios.
import { Global, INestApplication, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppController } from '../src/app.controller';
import { AppService } from '../src/app.service';
import { APP_OPTIONS, configureApp } from '../src/app.setup';
import { PasswordHasher } from '../src/common/crypto/password-hasher';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { validateEnv } from '../src/config/env.validation';
import { REFRESH_COOKIE_NAME } from '../src/modules/users/auth.constants';
import { UsersModule } from '../src/modules/users/users.module';
import { PrismaService } from '../src/shared/prisma/prisma.service';

const ORIGIN = 'https://app.pettag.test';
const EVIL = 'https://evil.example';
const PASSWORD = `Aa1-${randomBytes(9).toString('hex')}`;
const USER = { id: randomUUID(), email: 'victima-atacante@example.test', status: 'ACTIVE', deletedAt: null };
let userHash = '';

const fakePrisma = {
  user: {
    findUnique: async ({ where }: { where: { email: string } }) =>
      where.email === USER.email ? { ...USER, passwordHash: userHash } : null,
    create: async ({ data }: { data: { email: string } }) => ({
      id: randomUUID(),
      email: data.email,
      status: 'ACTIVE',
      createdAt: new Date(),
    }),
  },
  userSession: { create: async () => ({}) },
};

@Global()
@Module({ providers: [{ provide: PrismaService, useValue: fakePrisma }], exports: [PrismaService] })
class FakePrismaModule {}

const hasRefreshCookie = (res: request.Response) =>
  ((res.headers['set-cookie'] as unknown as string[] | undefined) ?? []).some((c) =>
    c.startsWith(`${REFRESH_COOKIE_NAME}=`),
  );

describe('M1: CSRF de login y registro (sin BD)', () => {
  let app: INestApplication<App>;
  const api = () => request(app.getHttpServer());
  const creds = () => ({ email: USER.email, password: PASSWORD });
  const fresh = () => ({ email: `n-${randomBytes(4).toString('hex')}@example.test`, password: PASSWORD });

  beforeAll(async () => {
    userHash = await new PasswordHasher().hash(PASSWORD);
    process.env.JWT_SECRET = randomBytes(48).toString('base64');
    process.env.DATABASE_URL = 'postgresql://u:aleatoria-9f3k@127.0.0.1:1/db';
    process.env.CORS_ORIGINS = ORIGIN;
    delete process.env.TRUST_PROXY;
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
        FakePrismaModule,
        UsersModule,
      ],
      controllers: [AppController],
      providers: [AppService, { provide: APP_FILTER, useClass: AllExceptionsFilter }],
    }).compile();
    app = moduleRef.createNestApplication(APP_OPTIONS);
    configureApp(app);
    await app.init();
  });
  afterAll(async () => {
    delete process.env.CORS_ORIGINS;
    await app?.close();
  });

  const urlencoded = (o: { email: string; password: string }) =>
    `email=${encodeURIComponent(o.email)}&password=${encodeURIComponent(o.password)}`;

  it.each(['login', 'register'])(
    '/auth/%s: formulario urlencoded o multipart desde otro origen → 403/415 y sin cookie',
    async (route) => {
      const body = route === 'login' ? creds() : fresh();
      const form = await api()
        .post(`/api/v1/auth/${route}`)
        .set('Origin', EVIL)
        .type('form')
        .send(urlencoded(body));
      const multipart = await api()
        .post(`/api/v1/auth/${route}`)
        .set('Origin', EVIL)
        .field('email', body.email)
        .field('password', body.password);
      // Lo que puede enviar un fetch no-cors sin preflight.
      const plain = await api()
        .post(`/api/v1/auth/${route}`)
        .set('Origin', EVIL)
        .set('Content-Type', 'text/plain')
        .send(JSON.stringify(body));
      for (const res of [form, multipart, plain]) {
        expect([403, 415]).toContain(res.status);
        expect(hasRefreshCookie(res)).toBe(false);
        expect(res.body.accessToken).toBeUndefined();
      }
    },
  );

  it.each(['login', 'register'])('/auth/%s: cada barrera por separado', async (route) => {
    const body = () => (route === 'login' ? creds() : fresh());
    // JSON desde otro origen o sin Origin → 403 ORIGIN_NOT_ALLOWED (AllowedOriginGuard).
    for (const origin of [EVIL, null, 'null']) {
      const r = api().post(`/api/v1/auth/${route}`);
      if (origin !== null) r.set('Origin', origin);
      const res = await r.send(body());
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ORIGIN_NOT_ALLOWED');
      expect(hasRefreshCookie(res)).toBe(false);
    }
    // Formulario desde el origen permitido → 415 (solo JSON), nunca se procesa el cuerpo.
    const form = await api().post(`/api/v1/auth/${route}`).set('Origin', ORIGIN).type('form').send(urlencoded(body()));
    expect(form.status).toBe(415);
    expect(form.body.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    const multipart = await api()
      .post(`/api/v1/auth/${route}`)
      .set('Origin', ORIGIN)
      .field('email', body().email)
      .field('password', PASSWORD);
    expect(multipart.status).toBe(415);
  });

  it('POST JSON desde el origen permitido sigue funcionando (login y registro con cookie)', async () => {
    const login = await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send(creds()).expect(201);
    expect(hasRefreshCookie(login)).toBe(true);
    expect(login.body.accessToken).toEqual(expect.any(String));
    const reg = await api()
      .post('/api/v1/auth/register')
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json; charset=utf-8')
      .send(JSON.stringify(fresh()))
      .expect(201);
    expect(hasRefreshCookie(reg)).toBe(true);
  });

  it('solo hay parser JSON (sin urlencoded) y el límite de cuerpo sigue en 100 kB', async () => {
    const stack = (app.getHttpAdapter().getInstance() as { router: { stack: { name: string }[] } }).router.stack;
    const names = stack.map((l) => l.name);
    expect(names).toContain('jsonParser');
    expect(names).not.toContain('urlencodedParser');
    await api()
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ ...creds(), x: 'a'.repeat(101 * 1024) })
      .expect(413);
  });

  it('GET y POST sin cuerpo no necesitan Content-Type', async () => {
    await api().get('/api/v1/health').expect(200);
    await api().post('/api/v1/auth/logout').set('Origin', ORIGIN).expect(204);
  });
});
