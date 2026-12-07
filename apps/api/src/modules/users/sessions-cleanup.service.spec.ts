import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { SessionsCleanupService } from './sessions-cleanup.service';

function setup(env: Record<string, string | undefined> = {}, executeRaw = jest.fn().mockResolvedValue(3)) {
  const prisma = { $executeRaw: executeRaw } as unknown as PrismaService;
  const config = { get: (name: string) => env[name] } as unknown as ConfigService;
  return { service: new SessionsCleanupService(prisma, config), executeRaw };
}

describe('SessionsCleanupService', () => {
  afterEach(() => jest.useRealTimers());

  it('no solapa ejecuciones: con una pasada en curso, la siguiente devuelve null sin consultar', async () => {
    let release!: (n: number) => void;
    const executeRaw = jest.fn(() => new Promise<number>((r) => (release = r)));
    const { service } = setup({}, executeRaw);
    const first = service.cleanup();
    await expect(service.cleanup()).resolves.toBeNull();
    expect(executeRaw).toHaveBeenCalledTimes(1);
    release(2);
    await expect(first).resolves.toBe(2);
    // Terminada la primera, se puede volver a ejecutar.
    const again = service.cleanup();
    release(5);
    await expect(again).resolves.toBe(5);
    expect(executeRaw).toHaveBeenCalledTimes(2);
  });

  it('un error libera el cerrojo (la siguiente pasada se ejecuta)', async () => {
    const executeRaw = jest.fn().mockRejectedValueOnce(new Error('bd caída')).mockResolvedValueOnce(1);
    const { service } = setup({}, executeRaw);
    await expect(service.cleanup()).rejects.toThrow('bd caída');
    await expect(service.cleanup()).resolves.toBe(1);
  });

  it('activada por defecto: programa la primera pasada y una diaria con unref; se cancela al cerrar', async () => {
    jest.useFakeTimers();
    const { service, executeRaw } = setup();
    service.onApplicationBootstrap();
    expect(service.isScheduled).toBe(true);
    await jest.advanceTimersByTimeAsync(60_000); // primera pasada
    expect(executeRaw).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(24 * 60 * 60 * 1000); // un día después
    expect(executeRaw).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
    expect(service.isScheduled).toBe(false);
    await jest.advanceTimersByTimeAsync(2 * 24 * 60 * 60 * 1000);
    expect(executeRaw).toHaveBeenCalledTimes(2);
  });

  it('los temporizadores no mantienen vivo el proceso (unref)', () => {
    const { service } = setup();
    service.onApplicationBootstrap();
    try {
      const timers = service as unknown as { firstRun: NodeJS.Timeout; interval: NodeJS.Timeout };
      expect(timers.firstRun.hasRef()).toBe(false);
      expect(timers.interval.hasRef()).toBe(false);
    } finally {
      service.onModuleDestroy();
    }
  });

  it('SESSION_CLEANUP_ENABLED=false no programa nada', async () => {
    jest.useFakeTimers();
    const { service, executeRaw } = setup({ SESSION_CLEANUP_ENABLED: 'FALSE' });
    service.onApplicationBootstrap();
    expect(service.isScheduled).toBe(false);
    await jest.advanceTimersByTimeAsync(3 * 24 * 60 * 60 * 1000);
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it('un fallo en la pasada programada no lanza (se registra y se reintenta al día siguiente)', async () => {
    jest.useFakeTimers();
    const executeRaw = jest.fn().mockRejectedValueOnce(new Error('bd caída')).mockResolvedValue(0);
    const { service } = setup({}, executeRaw);
    const log = jest.spyOn((service as unknown as { logger: { error: () => void } }).logger, 'error').mockImplementation(() => undefined);
    service.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(log).toHaveBeenCalledWith(expect.not.stringContaining('bd caída'));
    await jest.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(executeRaw).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
  });
});
