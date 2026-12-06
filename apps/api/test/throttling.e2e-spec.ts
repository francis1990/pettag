// Lote 4 (revisado en B5 / QA N-09): rate limit, trust proxy, igualación de tiempos de login,
// /health bajo carga, límite de refresh/logout y Cache-Control.
// Supertest SIN base de datos (Prisma simulado). Secretos ficticios de esta ejecución.
import { Global, INestApplication, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppController } from '../src/app.controller';
import { AppService } from '../src/app.service';
import { APP_OPTIONS, configureApp } from '../src/app.setup';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { AppThrottlerGuard } from '../src/common/throttling/app-throttler.guard';
import { buildThrottlerOptions, DEFAULT_LIMITS, ThrottleLimits } from '../src/common/throttling/throttler.config';
import { DEFAULT_DEV_CORS_ORIGIN, validateEnv } from '../src/config/env.validation';
import { PasswordHasher } from '../src/common/crypto/password-hasher';
import { UsersModule } from '../src/modules/users/users.module';
import { PrismaService } from '../src/shared/prisma/prisma.service';

/** Origen permitido por defecto (CORS_ORIGINS sin definir): todo /auth exige Origin (M1). */
const ORIGIN = DEFAULT_DEV_CORS_ORIGIN;

const PASSWORD = `Aa1-${randomBytes(9).toString('hex')}`;
const USER = { id: randomUUID(), email: 'ana@example.test', status: 'ACTIVE', deletedAt: null, createdAt: new Date() };
let userHash = '';

const fakePrisma = {
  user: {
    findUnique: async ({ where }: { where: { email: string } }) =>
      where.email === USER.email ? { ...USER, passwordHash: userHash } : null,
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

async function createApp(trustProxy?: string, limits: ThrottleLimits = { ...DEFAULT_LIMITS }) {
  process.env.JWT_SECRET = randomBytes(48).toString('base64');
  process.env.DATABASE_URL = 'postgresql://u:aleatoria-9f3k@127.0.0.1:1/db';
  if (trustProxy === undefined) delete process.env.TRUST_PROXY;
  else process.env.TRUST_PROXY = trustProxy;
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
      ThrottlerModule.forRoot(buildThrottlerOptions(limits)),
      FakePrismaModule,
      UsersModule,
    ],
    controllers: [AppController],
    providers: [
      AppService,
      { provide: APP_FILTER, useClass: AllExceptionsFilter },
      { provide: APP_GUARD, useClass: AppThrottlerGuard },
    ],
  }).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>(APP_OPTIONS);
  configureApp(app);
  await app.init();
  return app;
}

const login = (app: INestApplication<App>, body: object, ip?: string) => {
  const r = request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', ORIGIN);
  if (ip) r.set('X-Forwarded-For', ip);
  return r.send(body);
};

beforeAll(async () => {
  // Hash Argon2id real (mismos parámetros que producción): el usuario existente usa el algoritmo
  // nuevo, igual que el hash ficticio de los inexistentes.
  const hasher = new PasswordHasher();
  userHash = await hasher.hash(PASSWORD);
  await hasher.onModuleDestroy();
});

describe('Rate limit de /auth/login (sin BD)', () => {
  let app: INestApplication<App>;
  beforeEach(async () => (app = await createApp()));
  afterEach(async () => app.close());

  it('el 6.º login fallido en 1 minuto devuelve 429 con Retry-After', async () => {
    for (let i = 1; i <= 5; i++) {
      await login(app, { email: USER.email, password: 'Incorrecta-123456' }).expect(401);
    }
    const res = await login(app, { email: USER.email, password: 'Incorrecta-123456' });
    expect(res.status).toBe(429);
    const retry = Number(res.headers['retry-after']);
    expect(Number.isInteger(retry)).toBe(true);
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(60);
    expect(res.body).toEqual({
      code: 'TOO_MANY_REQUESTS',
      message: expect.any(String),
      requestId: expect.any(String),
      details: {},
    });
  });

  it('B5: el límite por IP es generoso (30/min, NAT) pero también frena emails distintos', async () => {
    for (let i = 0; i < DEFAULT_LIMITS.loginIp; i++) {
      await login(app, { email: `otro${i}@example.test`, password: 'Incorrecta-123456' }).expect(401);
    }
    await login(app, { email: 'otro-mas@example.test', password: 'Incorrecta-123456' }).expect(429);
  });

  it('un 429 no cubre rutas ajenas a /auth (health sigue respondiendo)', async () => {
    for (let i = 0; i < 6; i++) await login(app, { email: USER.email, password: 'x' });
    await request(app.getHttpServer()).get('/api/v1/health').expect(200);
  });

  it('el registro permite 3 por hora y por IP; el 4.º da 429 con Retry-After', async () => {
    const reg = () =>
      request(app.getHttpServer())
        .post('/api/v1/auth/register').set('Origin', ORIGIN)
        .send({ email: `n-${randomBytes(4).toString('hex')}@example.test`, password: PASSWORD });
    for (let i = 0; i < 3; i++) await reg().expect(201);
    const res = await reg();
    expect(res.status).toBe(429);
    const retry = Number(res.headers['retry-after']);
    expect(retry).toBeGreaterThan(60);
    expect(retry).toBeLessThanOrEqual(3600);
  });
});

describe('B5: email + IP y tope global por email (con TRUST_PROXY=1)', () => {
  let app: INestApplication<App>;
  beforeEach(async () => (app = await createApp('1')));
  afterEach(async () => app.close());

  it('el límite estricto es por email + IP: desde otra IP la víctima sigue entrando', async () => {
    for (let i = 0; i < DEFAULT_LIMITS.login; i++) {
      await login(app, { email: USER.email, password: 'Incorrecta-123456' }, '203.0.113.66').expect(401);
    }
    // El atacante (203.0.113.66) queda bloqueado para ese email, también con la contraseña buena...
    await login(app, { email: USER.email, password: PASSWORD }, '203.0.113.66').expect(429);
    // ...pero la víctima, desde su IP, entra (antes de B5, el 429 era para todas las IP).
    await login(app, { email: USER.email, password: PASSWORD }, '198.51.100.20').expect(201);
    // Y el mismo atacante puede seguir con otros emails (lo frena el límite por IP, más alto).
    await login(app, { email: 'otra@example.test', password: 'x' }, '203.0.113.66').expect(401);
  });

  it('tope global por email: 30 por hora desde IPs distintas (email normalizado); el 31.º da 429', async () => {
    const variants = ['ana@example.test', 'ANA@example.test', 'Ana@Example.test', 'ana@EXAMPLE.test', 'AnA@example.test'];
    for (let i = 0; i < DEFAULT_LIMITS.loginEmail; i++) {
      await login(app, { email: variants[i % variants.length], password: 'Incorrecta-123456' }, `203.0.113.${i + 1}`).expect(401);
    }
    const res = await login(app, { email: 'ana@example.test', password: 'Incorrecta-123456' }, '203.0.113.99');
    expect(res.status).toBe(429);
    const retry = Number(res.headers['retry-after']);
    expect(retry).toBeGreaterThan(60); // ventana de una hora
    expect(retry).toBeLessThanOrEqual(3600);
    // otro email desde otra IP sigue pasando
    await login(app, { email: 'distinto@example.test', password: 'x' }, '203.0.113.100').expect(401);
  });

  it('con TRUST_PROXY=1 la IP del cliente sale de X-Forwarded-For (no cuenta al proxy)', async () => {
    for (let i = 0; i < DEFAULT_LIMITS.loginIp; i++) {
      await login(app, { email: `u${i}@example.test`, password: 'x' }, '198.51.100.7').expect(401);
    }
    await login(app, { email: 'u-mas@example.test', password: 'x' }, '198.51.100.7').expect(429);
    await login(app, { email: 'u-mas@example.test', password: 'x' }, '198.51.100.8').expect(401);
  });
});

describe('TRUST_PROXY desactivado por defecto', () => {
  it('X-Forwarded-For no sirve para evadir el límite', async () => {
    const app = await createApp();
    try {
      for (let i = 0; i < DEFAULT_LIMITS.loginIp; i++) {
        await login(app, { email: `u${i}@example.test`, password: 'x' }, `192.0.2.${i + 1}`).expect(401);
      }
      await login(app, { email: 'u-mas@example.test', password: 'x' }, '192.0.2.200').expect(429);
    } finally {
      await app.close();
    }
  });
});

describe('QA N-09: límite de refresh/logout y Cache-Control: no-store', () => {
  let app: INestApplication<App>;
  beforeEach(async () => (app = await createApp()));
  afterEach(async () => app.close());
  const post = (path: string) => request(app.getHttpServer()).post(`/api/v1/auth/${path}`).set('Origin', ORIGIN);

  it('refresh y logout comparten un límite propio de 60 por IP y minuto', async () => {
    for (let i = 0; i < DEFAULT_LIMITS.session; i++) {
      await post(i % 2 ? 'logout' : 'refresh').expect(i % 2 ? 204 : 401);
    }
    const res = await post('refresh');
    expect(res.status).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    await post('logout').expect(429);
    // El resto de la API no se ve afectado.
    await request(app.getHttpServer()).get('/api/v1/health').expect(200);
  });

  it('login, registro, refresh y logout responden con Cache-Control: no-store', async () => {
    const reg = await post('register').send({ email: `n-${randomBytes(4).toString('hex')}@example.test`, password: PASSWORD });
    expect(reg.status).toBe(201);
    const ok = await post('login').send({ email: USER.email, password: PASSWORD });
    expect(ok.status).toBe(201);
    const bad = await post('login').send({ email: USER.email, password: 'Incorrecta-123456' });
    expect(bad.status).toBe(401);
    const refresh = await post('refresh');
    expect(refresh.status).toBe(401);
    const out = await post('logout');
    expect(out.status).toBe(204);
    for (const res of [reg, ok, bad, refresh, out]) expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('Igualación de tiempos de login (QA F-06)', () => {
  it('usuario inexistente vs. contraseña errónea: medianas dentro de ±20 %', async () => {
    const app = await createApp(undefined, { ...DEFAULT_LIMITS, global: 1000, login: 1000, loginIp: 1000, loginEmail: 1000 });
    try {
      const time = async (email: string) => {
        const t = process.hrtime.bigint();
        await login(app, { email, password: 'Incorrecta-123456' }).expect(401);
        return Number(process.hrtime.bigint() - t) / 1e6;
      };
      await time(USER.email); // calentamiento
      const known: number[] = [];
      const unknown: number[] = [];
      for (let i = 0; i < 7; i++) {
        known.push(await time(USER.email));
        unknown.push(await time(`no-existe-${i}@example.test`));
      }
      const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
      const ratio = median(unknown) / median(known);
      // eslint-disable-next-line no-console
      console.log(`login mediana: existente=${median(known).toFixed(0)} ms, inexistente=${median(unknown).toFixed(0)} ms, ratio=${ratio.toFixed(3)}`);
      expect(ratio).toBeGreaterThan(0.8);
      expect(ratio).toBeLessThan(1.2);
    } finally {
      await app.close();
    }
  }, 60_000);
});

describe('/health bajo carga de /auth/login', () => {
  async function floodAndMeasure(limits: ThrottleLimits) {
    const app = await createApp(undefined, limits);
    try {
      await app.listen(0, '127.0.0.1'); // un único servidor: supertest abriría 51 listeners efímeros
      const url = await app.getUrl();
      const flood = Array.from({ length: 50 }, (_, i) =>
        request(url)
          .post('/api/v1/auth/login').set('Origin', ORIGIN)
          .send({ email: `flood-${i}@example.test`, password: 'Incorrecta-123456' })
          .then((r) => r.status),
      );
      await new Promise((r) => setTimeout(r, 50)); // que el aluvión esté en vuelo
      const t = process.hrtime.bigint();
      await request(url).get('/api/v1/health').expect(200);
      const ms = Number(process.hrtime.bigint() - t) / 1e6;
      const statuses = await Promise.all(flood);
      const count = (code: number) => statuses.filter((s) => s === code).length;
      // eslint-disable-next-line no-console
      console.log(`/health durante 50 logins: ${ms.toFixed(0)} ms; 401=${count(401)}, 429=${count(429)}`);
      return { ms, count };
    } finally {
      await app.close();
    }
  }

  it('50 logins concurrentes (límites reales) no impiden que /health responda en < 1 s', async () => {
    const { ms, count } = await floodAndMeasure({ ...DEFAULT_LIMITS });
    expect(ms).toBeLessThan(1000);
    // 50 emails distintos desde una IP: pasan los 30 del límite por IP (B5) y el resto da 429.
    expect(count(401)).toBe(DEFAULT_LIMITS.loginIp);
    expect(count(429)).toBe(50 - DEFAULT_LIMITS.loginIp);
  }, 60_000);

  it('aun sin límite de login, las 50 verificaciones Argon2id reales no bloquean /health (threadpool nativo)', async () => {
    const { ms, count } = await floodAndMeasure({
      ...DEFAULT_LIMITS,
      global: 100_000,
      login: 100_000,
      loginIp: 100_000,
      loginEmail: 100_000,
    });
    expect(ms).toBeLessThan(1000);
    expect(count(401)).toBe(50);
  }, 120_000);
});
