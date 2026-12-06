// Limpieza diaria de user_sessions contra PostgreSQL real, con datos y fechas controlados.
// Solo con E2E_DB=1 y una BD DESECHABLE (ver auth-sessions.e2e-spec.ts).
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { APP_OPTIONS, configureApp } from '../src/app.setup';
import { SessionsCleanupService } from '../src/modules/users/sessions-cleanup.service';
import { PrismaService } from '../src/shared/prisma/prisma.service';

const enabled = process.env.E2E_DB === '1';
const d = enabled ? describe : describe.skip;

const DAY = 86_400_000;
const HOUR = 3_600_000;

d('Limpieza de user_sessions (PostgreSQL real)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cleanup: SessionsCleanupService;
  // Instante fijo de la pasada: todas las fechas se calculan respecto a él.
  const NOW = new Date();
  const at = (ms: number) => new Date(NOW.getTime() + ms);

  beforeAll(async () => {
    process.env.SESSION_CLEANUP_ENABLED = 'false'; // solo pasadas manuales con NOW controlado
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication(APP_OPTIONS);
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    cleanup = app.get(SessionsCleanupService);
    expect(cleanup.isScheduled).toBe(false);
  }, 60_000);

  afterAll(async () => {
    delete process.env.SESSION_CLEANUP_ENABLED;
    await app?.close();
  });

  async function newUser() {
    return prisma.user.create({
      data: { email: `c-${randomBytes(6).toString('hex')}@example.test`, passwordHash: 'x', status: 'ACTIVE' },
    });
  }

  /** Fila de sesión con fechas controladas; `familyId` por defecto = su id (fila raíz). */
  async function row(userId: string, data: { familyId?: string; expiresAt: Date; revokedAt?: Date; rotatedAt?: Date; replacedById?: string }) {
    const id = randomUUID();
    await prisma.userSession.create({
      data: {
        id,
        userId,
        familyId: data.familyId ?? id,
        refreshTokenHash: randomBytes(32).toString('hex'),
        expiresAt: data.expiresAt,
        revokedAt: data.revokedAt,
        rotatedAt: data.rotatedAt,
        createdAt: at(-20 * DAY),
        userAgent: 'jest-e2e',
      },
    });
    return id;
  }

  it('borra caducadas > 1 día y revocadas > 30 días; conserva el resto y las rotadas de familias vivas', async () => {
    const u = await newUser();
    const ids = {
      expired2d: await row(u.id, { expiresAt: at(-2 * DAY) }),
      expired12h: await row(u.id, { expiresAt: at(-12 * HOUR) }),
      revoked31d: await row(u.id, { expiresAt: at(DAY), revokedAt: at(-31 * DAY) }),
      revoked29d: await row(u.id, { expiresAt: at(DAY), revokedAt: at(-29 * DAY) }),
      active: await row(u.id, { expiresAt: at(5 * DAY) }),
    };
    // Familia viva: raíz y segunda fila rotadas y caducadas hace días; la tercera, vigente.
    const liveRoot = await row(u.id, { expiresAt: at(-6 * DAY), rotatedAt: at(-8 * DAY) });
    const liveMid = await row(u.id, { familyId: liveRoot, expiresAt: at(-3 * DAY), rotatedAt: at(-2 * DAY) });
    const liveHead = await row(u.id, { familyId: liveRoot, expiresAt: at(3 * DAY) });
    // Familia muerta (la última fila también caducó hace más de un día): se borra entera.
    const deadRoot = await row(u.id, { expiresAt: at(-10 * DAY), rotatedAt: at(-12 * DAY) });
    const deadHead = await row(u.id, { familyId: deadRoot, expiresAt: at(-2 * DAY) });
    // Familia revocada hace 31 días, con una fila que aún no ha caducado: se borra entera.
    const revRoot = await row(u.id, { expiresAt: at(-5 * DAY), rotatedAt: at(-32 * DAY), revokedAt: at(-31 * DAY) });
    const revHead = await row(u.id, { familyId: revRoot, expiresAt: at(2 * DAY), revokedAt: at(-31 * DAY) });

    const deleted = await cleanup.cleanup(NOW);
    expect(deleted).toBeGreaterThanOrEqual(6);

    const left = new Set(
      (await prisma.userSession.findMany({ where: { userId: u.id }, select: { id: true } })).map((r) => r.id),
    );
    expect([...left].sort()).toEqual(
      [ids.expired12h, ids.revoked29d, ids.active, liveRoot, liveMid, liveHead].sort(),
    );
    for (const gone of [ids.expired2d, ids.revoked31d, deadRoot, deadHead, revRoot, revHead]) {
      expect(left.has(gone)).toBe(false);
    }
    // Una segunda pasada con el mismo instante no borra nada más (idempotente).
    const again = await cleanup.cleanup(NOW);
    expect(await prisma.userSession.count({ where: { userId: u.id } })).toBe(6);
    expect(again).toBeGreaterThanOrEqual(0);
  });

  it('cuando la familia viva termina, sus filas rotadas se borran en la pasada siguiente', async () => {
    const u = await newUser();
    const root = await row(u.id, { expiresAt: at(-6 * DAY), rotatedAt: at(-8 * DAY) });
    const head = await row(u.id, { familyId: root, expiresAt: at(-2 * DAY) }); // la última ya caducó
    await cleanup.cleanup(NOW);
    expect(await prisma.userSession.count({ where: { id: { in: [root, head] } } })).toBe(0);
  });

  it('no se solapan dos pasadas a la vez en la misma instancia', async () => {
    const [a, b] = await Promise.all([cleanup.cleanup(NOW), cleanup.cleanup(NOW)]);
    expect([a, b].filter((r) => r === null)).toHaveLength(1);
  });

  it('el instante se compara en UTC aunque la sesión de PostgreSQL tenga otra zona horaria', async () => {
    const u = await newUser();
    // Caducada hace 1 día y 30 min: se borra. Caducada hace 23 h 30 min: se conserva.
    const old = await row(u.id, { expiresAt: at(-DAY - 30 * 60_000) });
    const recent = await row(u.id, { expiresAt: at(-DAY + 30 * 60_000) });
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL TIME ZONE 'Pacific/Kiritimati'`); // UTC+14
      const svc = new SessionsCleanupService(tx as unknown as PrismaService, { get: () => 'false' } as never);
      await svc.cleanup(NOW);
    });
    const left = (await prisma.userSession.findMany({ where: { userId: u.id }, select: { id: true } })).map((r) => r.id);
    expect(left).toEqual([recent]);
    expect(left).not.toContain(old);
  });
});
