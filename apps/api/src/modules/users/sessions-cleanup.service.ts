import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { parseFlag } from '../../config/env.validation';
import { PrismaService } from '../../shared/prisma/prisma.service';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** Primera pasada poco después de arrancar (si la API se reinicia a diario, también limpia). */
export const SESSION_CLEANUP_FIRST_RUN_MS = MINUTE_MS;
export const SESSION_CLEANUP_INTERVAL_MS = DAY_MS;

/**
 * Limpieza diaria de `user_sessions` (plazo de conservación: docs/seguridad/auth-v2.md §7).
 * Borra las filas caducadas hace más de 1 día y las revocadas hace más de 30 días, salvo las de
 * una familia viva (con una fila vigente: ni revocada, ni rotada, ni caducada). Así nunca se
 * pierden las filas rotadas que sirven para detectar la reutilización de un refresh.
 *
 * Sin dependencias nuevas: un setInterval con unref (no mantiene vivo el proceso), protegido
 * contra ejecuciones solapadas y desactivable con SESSION_CLEANUP_ENABLED=false. Con varias
 * instancias de la API, cada una lo ejecuta; el DELETE es idempotente.
 */
@Injectable()
export class SessionsCleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(SessionsCleanupService.name);
  private readonly enabled: boolean;
  private firstRun?: NodeJS.Timeout;
  private interval?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    // validateEnv ya rechaza valores que no sean true/false; por defecto, activada.
    this.enabled = parseFlag(config.get('SESSION_CLEANUP_ENABLED')) ?? true;
  }

  get isScheduled(): boolean {
    return this.interval !== undefined;
  }

  onApplicationBootstrap() {
    if (!this.enabled) {
      this.logger.log('Limpieza de user_sessions desactivada (SESSION_CLEANUP_ENABLED=false)');
      return;
    }
    this.firstRun = setTimeout(() => void this.runSafely(), SESSION_CLEANUP_FIRST_RUN_MS).unref();
    this.interval = setInterval(() => void this.runSafely(), SESSION_CLEANUP_INTERVAL_MS).unref();
  }

  onModuleDestroy() {
    clearTimeout(this.firstRun);
    clearInterval(this.interval);
    this.firstRun = undefined;
    this.interval = undefined;
  }

  /**
   * Una pasada. Devuelve las filas borradas, o null si ya había otra en curso (no se solapan).
   * `now` solo se pasa en pruebas.
   */
  async cleanup(now: Date = new Date()): Promise<number | null> {
    if (this.running) return null;
    this.running = true;
    try {
      // Las columnas son timestamp sin zona en UTC (Prisma): se compara contra `now` en UTC,
      // sea cual sea la zona horaria de la sesión de PostgreSQL.
      const iso = now.toISOString();
      return await this.prisma.$executeRaw`
        DELETE FROM "user_sessions" s
        WHERE (
            s."expiresAt" < (CAST(${iso} AS timestamptz) AT TIME ZONE 'UTC') - INTERVAL '1 day'
            OR s."revokedAt" < (CAST(${iso} AS timestamptz) AT TIME ZONE 'UTC') - INTERVAL '30 days'
          )
          AND NOT EXISTS (
            SELECT 1 FROM "user_sessions" l
            WHERE l."familyId" = s."familyId"
              AND l."revokedAt" IS NULL
              AND l."rotatedAt" IS NULL
              AND l."expiresAt" > (CAST(${iso} AS timestamptz) AT TIME ZONE 'UTC')
          )`;
    } finally {
      this.running = false;
    }
  }

  private async runSafely() {
    try {
      const deleted = await this.cleanup();
      if (deleted !== null) this.logger.log(`Limpieza de user_sessions: ${deleted} filas borradas`);
    } catch (error) {
      // Sin datos de las filas: solo el tipo de error. Se reintenta en la siguiente pasada.
      this.logger.error(`Limpieza de user_sessions fallida (${(error as Error)?.name ?? 'Error'})`);
    }
  }
}
