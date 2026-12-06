// Hallazgos de Security S8 y N-B/N-D (y N-02/N-03 de QA a nivel HTTP) sin BD (Prisma simulado).
import { Global, INestApplication, Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppController } from '../src/app.controller';
import { AppService } from '../src/app.service';
import { APP_OPTIONS, configureApp } from '../src/app.setup';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { DEFAULT_DEV_CORS_ORIGIN, validateEnv } from '../src/config/env.validation';
import { UsersModule } from '../src/modules/users/users.module';
import { PrismaService } from '../src/shared/prisma/prisma.service';

/** Origen permitido por defecto (CORS_ORIGINS sin definir): todo /auth exige Origin (M1). */
const ORIGIN = DEFAULT_DEV_CORS_ORIGIN;

const fakePrisma = {
  user: {
    findUnique: async () => null,
    findFirst: async () => null,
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

describe('Endurecimiento de entrada (sin BD)', () => {
  let app: INestApplication<App>;
  const api = () => request(app.getHttpServer());
  const email = () => `h-${randomBytes(4).toString('hex')}@example.test`;
  const base = 'Aa1-'; // mayúscula, minúscula y número para cumplir el DTO

  beforeAll(async () => {
    process.env.JWT_SECRET = randomBytes(48).toString('base64');
    process.env.DATABASE_URL = 'postgresql://u:aleatoria-9f3k@127.0.0.1:1/db';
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
  afterAll(async () => app?.close());

  describe('S8 (Auth v2): contraseña ≤ 256 bytes UTF-8 (registro y login)', () => {
    const pw = (bytes: number, ch = 'a') => base + ch.repeat(bytes - 4);
    const TOO_LONG = 'password must not exceed 256 bytes (UTF-8)';

    it('73..256 bytes ya pasan (Argon2id no trunca); 257 dan 400 con mensaje fijo', async () => {
      await api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: email(), password: pw(73) }).expect(201);
      await api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: email(), password: pw(256) }).expect(201);
      const reg = await api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: email(), password: pw(257) }).expect(400);
      expect(reg.body.code).toBe('VALIDATION_ERROR');
      expect(reg.body.details.errors).toContain(TOO_LONG);
      await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: email(), password: pw(256) }).expect(401);
      const log = await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: email(), password: pw(257) }).expect(400);
      expect(log.body.details.errors).toContain(TOO_LONG);
    });

    it('cuenta bytes y no caracteres: 40 "ñ" (84 bytes) ahora pasa; 128 "ñ" (260 bytes) → 400; emoji', async () => {
      const long = base + 'ñ'.repeat(40);
      expect(Buffer.byteLength(long)).toBe(84);
      await api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: email(), password: long }).expect(201);
      await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: email(), password: long }).expect(401);
      const tooLong = base + 'ñ'.repeat(128); // 132 caracteres, 260 bytes
      await api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: email(), password: tooLong }).expect(400);
      await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: email(), password: tooLong }).expect(400);
      const emoji = base + '🐶'.repeat(63); // 4 + 252 = 256 bytes
      expect(Buffer.byteLength(emoji)).toBe(256);
      await api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: email(), password: emoji }).expect(201);
      await api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: email(), password: emoji + 'a' }).expect(400);
    });

    it('la respuesta 400 no refleja la contraseña', async () => {
      const secret = `${base}${'Zz'.repeat(130)}`;
      const res = await api().post('/api/v1/auth/register').set('Origin', ORIGIN).send({ email: email(), password: secret }).expect(400);
      expect(JSON.stringify(res.body)).not.toContain('ZzZz');
    });
  });

  describe('N-B: 400 del parser de JSON con mensaje fijo', () => {
    const cases: [string, () => request.Test][] = [
      ['JSON cortado', () => api().post('/api/v1/auth/login').set('Origin', ORIGIN).set('Content-Type', 'application/json').send('{"email":"a@b.cc","password":"SECRETO-visible')],
      ['JSON inválido', () => api().post('/api/v1/auth/login').set('Origin', ORIGIN).set('Content-Type', 'application/json').send('{"email": hola-SECRETO}')],
      ['vacío con content-type json y basura', () => api().post('/api/v1/auth/login').set('Origin', ORIGIN).set('Content-Type', 'application/json').send('SECRETO')],
    ];
    it.each(cases)('%s → 400 "Solicitud mal formada." sin eco', async (_n, make) => {
      const res = await make();
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('BAD_REQUEST');
      expect(res.body.message).toBe('Solicitud mal formada.');
      expect(JSON.stringify(res.body)).not.toMatch(/SECRETO|position|Unexpected|Unterminated|decode/i);
    });

    it('los errores de validación y de texto de la app siguen informando', async () => {
      const v = await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: 'no-email', password: 'x' }).expect(400);
      expect(v.body.code).toBe('VALIDATION_ERROR');
      const t = await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: email(), password: 'a\u0001b' }).expect(400);
      expect(t.body.code).toBe('INVALID_TEXT');
      expect(t.body.message).toMatch(/caracteres de control/);
    });
  });

  describe('N-D: profundidad máxima → 400 (fail-closed)', () => {
    const nest = (n: number) => {
      let v: unknown = 'x';
      for (let i = 0; i < n; i++) v = { a: v };
      return v;
    };
    it('un objeto demasiado profundo da 400 con mensaje de profundidad, no se ignora', async () => {
      const res = await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: email(), password: 'x', extra: nest(25) }).expect(400);
      expect(res.body.code).toBe('INVALID_TEXT');
      expect(res.body.message).toMatch(/profundidad/);
    });
    it('un NUL a más de 20 niveles ya no escapa a la comprobación', async () => {
      const res = await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: email(), password: 'x', extra: nest(30) }).expect(400);
      expect(res.body.message).toMatch(/profundidad/);
    });
    it('un array profundo también', async () => {
      let v: unknown = 'x';
      for (let i = 0; i < 25; i++) v = [v];
      const res = await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: email(), password: 'x', extra: v }).expect(400);
      expect(res.body.message).toMatch(/profundidad/);
    });
  });

  describe('N-03 / N-02 en HTTP sin BD', () => {
    it('query con NUL o control → 400 también en rutas sin @Query()', async () => {
      await api().get('/api/v1/health?x=%00').expect(400);
      await api().get('/api/v1/health?x=%07').expect(400);
      await api().get('/api/v1/health?x=ok').expect(200);
    });
  });

  describe('N-C: un 500 no inyecta líneas en el log', () => {
    it('el log de un error con líneas "at ..." en el mensaje no las contiene', async () => {
      const spy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const original = fakePrisma.user.findUnique;
      fakePrisma.user.findUnique = async () => {
        throw new Error('db caída\n    at evil (user-supplied-line:1:1)');
      };
      try {
        await api().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: email(), password: 'Aa1-xxxxxxxxxxxx' }).expect(500);
        const logged = String(spy.mock.calls[0][0]);
        expect(logged).not.toContain('evil');
        expect(logged).not.toContain('user-supplied-line');
        for (const l of logged.split('\n').slice(1)) expect(l).toMatch(/^ {4}at /);
      } finally {
        fakePrisma.user.findUnique = original;
        spy.mockRestore();
      }
    });
  });
});
