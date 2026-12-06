import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { hashRefreshToken, SessionsService } from './sessions.service';

/** Reloj fijo (temporizadores falsos): las pruebas de tiempos no dependen de la carga de la máquina. */
const NOW = new Date('2026-12-06T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);

const USER = { id: '3f2b8c1e-9a4d-4e6b-8c1f-2d7a5b9e0c11', email: 'a@b.c', status: 'ACTIVE', deletedAt: null };

function row(over: Record<string, unknown> = {}) {
  return {
    id: 'row-1',
    userId: USER.id,
    familyId: 'fam-1',
    refreshTokenHash: hashRefreshToken('rt'),
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    rotatedAt: null,
    replacedBy: null,
    userAgent: 'ua',
    user: USER,
    ...over,
  };
}

const DAY = 24 * 60 * 60 * 1000;

/** `root`: la fila raíz de la familia (id = familyId) con su createdAt; null = no existe. */
function setup(current: unknown, claimedCount = 1, root: { createdAt: Date } | null = { createdAt: new Date() }) {
  const create = jest.fn().mockResolvedValue({});
  const findUnique = jest.fn(async (args: { where: { id?: string } }) =>
    args.where.id !== undefined ? root : current,
  );
  const updateMany = jest.fn().mockResolvedValue({ count: 0 });
  const txUpdateMany = jest.fn().mockResolvedValue({ count: claimedCount });
  const prisma = {
    userSession: { findUnique, create, updateMany },
    $transaction: (fn: (tx: unknown) => unknown) =>
      fn({ userSession: { create, updateMany: txUpdateMany } }),
  } as unknown as PrismaService;
  const jwt = { signAsync: jest.fn().mockResolvedValue('jwt') } as unknown as JwtService;
  return { service: new SessionsService(prisma, jwt), updateMany, txUpdateMany, create };
}

describe('SessionsService.rotate', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  });
  afterEach(() => jest.useRealTimers());

  it('guarda solo el SHA-256 del refresh (hex de 64)', () => {
    expect(hashRefreshToken('x')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRefreshToken('x')).not.toContain('x'.repeat(2));
  });

  it('rota: crea la fila siguiente en la misma familia y reclama la actual con un UPDATE condicional', async () => {
    const { service, txUpdateMany, create, updateMany } = setup(row());
    const r = await service.rotate('rt');
    expect(r.ok).toBe(true);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ familyId: 'fam-1', userId: USER.id }) }),
    );
    expect(txUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'row-1', rotatedAt: null, revokedAt: null } }),
    );
    expect(updateMany).not.toHaveBeenCalled(); // no revoca nada
  });

  it('perder la carrera (otra petición reclamó la fila antes) → 401 sin revocar la familia ni borrar la cookie', async () => {
    const { service, updateMany } = setup(row(), 0);
    await expect(service.rotate('rt')).resolves.toEqual({ ok: false, reason: 'race', clearCookie: false });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ['rotado hace 15 s justos (fuera de la gracia)', { rotatedAt: ago(15_000), replacedBy: { rotatedAt: null, revokedAt: null } }],
    ['rotado hace 16 s (fuera de la gracia)', { rotatedAt: ago(16_000), replacedBy: { rotatedAt: null, revokedAt: null } }],
    ['rotado hace 1 s con el sucesor ya usado', { rotatedAt: ago(1000), replacedBy: { rotatedAt: ago(0), revokedAt: null } }],
    ['rotado hace 1 s con el sucesor revocado', { rotatedAt: ago(1000), replacedBy: { rotatedAt: null, revokedAt: ago(0) } }],
    ['rotado sin sucesor', { rotatedAt: ago(1000), replacedBy: null }],
    ['revocado', { revokedAt: ago(0) }],
    ['revocado y rotado hace 1 s', { revokedAt: ago(0), rotatedAt: ago(1000), replacedBy: { rotatedAt: null, revokedAt: null } }],
  ])('presentar un refresh %s es reutilización: revoca la familia', async (_n, over) => {
    const { service, updateMany } = setup(row(over));
    await expect(service.rotate('rt')).resolves.toMatchObject({ ok: false, reason: 'reused' });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { familyId: 'fam-1', revokedAt: null } }),
    );
  });

  it('caducado → 401 sin revocar; desconocido → 401', async () => {
    const expired = setup(row({ expiresAt: new Date(Date.now() - 1) }));
    await expect(expired.service.rotate('rt')).resolves.toMatchObject({ ok: false, reason: 'expired' });
    expect(expired.updateMany).not.toHaveBeenCalled();
    const unknown = setup(null);
    await expect(unknown.service.rotate('rt')).resolves.toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('usuario no activo o borrado → 401 y familia revocada', async () => {
    for (const user of [{ ...USER, status: 'DISABLED' }, { ...USER, deletedAt: new Date() }]) {
      const { service, updateMany } = setup(row({ user }));
      await expect(service.rotate('rt')).resolves.toMatchObject({ ok: false, reason: 'inactive-user' });
      expect(updateMany).toHaveBeenCalled();
    }
  });

  describe('B4: gracia de 15 s para el refresh concurrente', () => {
    it.each([0, 5, 1000, 14_999])(
      'rotado hace %i ms con el sucesor sin usar → carrera: 401 sin revocar ni borrar la cookie',
      async (ms) => {
        const { service, updateMany, create } = setup(
          row({ rotatedAt: ago(ms), replacedBy: { rotatedAt: null, revokedAt: null } }),
        );
        await expect(service.rotate('rt')).resolves.toEqual({ ok: false, reason: 'race', clearCookie: false });
        expect(updateMany).not.toHaveBeenCalled();
        expect(create).not.toHaveBeenCalled();
      },
    );
  });

  describe('B1: caducidad absoluta de la familia (30 días desde el login)', () => {
    const nextExpiresAt = (create: jest.Mock) =>
      (create.mock.calls[0][0] as { data: { expiresAt: Date } }).data.expiresAt.getTime();

    it('familia reciente: el refresh nuevo vence en 14 días (deslizante)', async () => {
      const { service, create } = setup(row(), 1, { createdAt: new Date(Date.now() - DAY) });
      const before = Date.now();
      const r = await service.rotate('rt');
      expect(r.ok).toBe(true);
      expect(nextExpiresAt(create)).toBeGreaterThanOrEqual(before + 14 * DAY);
      expect(nextExpiresAt(create)).toBeLessThanOrEqual(Date.now() + 14 * DAY);
    });

    it('familia de hace 20 días: el refresh nuevo vence al cumplir 30 días, no a los 14', async () => {
      const start = new Date(Date.now() - 20 * DAY);
      const { service, create } = setup(row(), 1, { createdAt: start });
      const r = await service.rotate('rt');
      expect(r.ok).toBe(true);
      expect(nextExpiresAt(create)).toBe(start.getTime() + 30 * DAY);
      if (r.ok) expect(r.session.refreshExpiresAt.getTime()).toBe(start.getTime() + 30 * DAY);
    });

    it('familia de más de 30 días o sin fila raíz → 401 expired, sin crear fila ni revocar', async () => {
      for (const root of [{ createdAt: new Date(Date.now() - 30 * DAY - 1000) }, null]) {
        const { service, create, updateMany } = setup(row(), 1, root);
        await expect(service.rotate('rt')).resolves.toEqual({ ok: false, reason: 'expired', clearCookie: true });
        expect(create).not.toHaveBeenCalled();
        expect(updateMany).not.toHaveBeenCalled();
      }
    });
  });
});
