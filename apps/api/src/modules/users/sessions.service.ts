import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { REFRESH_FAMILY_MAX_MS, REFRESH_TOKEN_BYTES, REFRESH_TTL_MS } from './auth.constants';

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface SessionUser {
  id: string;
  email: string;
  status: string;
}

export type RotateResult =
  | { ok: true; session: IssuedSession; user: SessionUser }
  /**
   * `clearCookie: false` solo cuando se pierde la carrera atómica contra otra rotación del mismo
   * token: la respuesta ganadora ya fija la cookie nueva y borrarla aquí podría pisarla.
   */
  | { ok: false; reason: 'invalid' | 'expired' | 'reused' | 'inactive-user' | 'race'; clearCookie: boolean };

/** SHA-256 hex: el refresh tiene 256 bits de entropía, no necesita un hash lento. */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

class RotationRaceLost extends Error {}

const USER_AGENT_MAX = 256;
function cleanUserAgent(ua: unknown): string | null {
  if (typeof ua !== 'string' || ua.length === 0) return null;
  // eslint-disable-next-line no-control-regex
  return ua.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, USER_AGENT_MAX) || null;
}

/**
 * Sesiones con refresh opaco rotatorio (Auth v2).
 * - Una fila de `user_sessions` por refresh emitido; las de un mismo login comparten `familyId`.
 * - El access JWT lleva `sid` = id de la fila con la que se emitió; el guard lo comprueba.
 * - Rotar marca la fila con `rotatedAt` mediante un UPDATE condicional: de dos rotaciones
 *   concurrentes solo una gana. Presentar después un refresh ya rotado o revocado se trata como
 *   robo y revoca toda la familia.
 * - Logout revoca la familia entera (todas las filas y, por tanto, todos sus `sid`).
 * - Caducidad: 14 días de inactividad (deslizante) y 30 días como máximo desde el login (B1). El
 *   inicio de la familia es el `createdAt` de su primera fila, cuyo `id` es el `familyId`.
 */
@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async start(userId: string, userAgent?: unknown): Promise<IssuedSession> {
    const id = randomUUID();
    const refreshToken = this.newRefreshToken();
    const refreshExpiresAt = new Date(Date.now() + REFRESH_TTL_MS);
    await this.prisma.userSession.create({
      data: {
        id,
        userId,
        familyId: id,
        refreshTokenHash: hashRefreshToken(refreshToken),
        expiresAt: refreshExpiresAt,
        userAgent: cleanUserAgent(userAgent),
      },
    });
    return { accessToken: await this.signAccess(userId, id), refreshToken, refreshExpiresAt };
  }

  async rotate(refreshToken: string): Promise<RotateResult> {
    const now = new Date();
    const current = await this.prisma.userSession.findUnique({
      where: { refreshTokenHash: hashRefreshToken(refreshToken) },
      include: { user: { select: { id: true, email: true, status: true, deletedAt: true } } },
    });
    if (!current) return { ok: false, reason: 'invalid', clearCookie: true };

    if (current.revokedAt || current.rotatedAt) {
      // Reutilización de un refresh ya canjeado o revocado: alguien más tiene la familia.
      await this.revokeFamily(current.familyId);
      return { ok: false, reason: 'reused', clearCookie: true };
    }
    if (current.expiresAt <= now) return { ok: false, reason: 'expired', clearCookie: true };
    if (current.user.status !== 'ACTIVE' || current.user.deletedAt) {
      await this.revokeFamily(current.familyId);
      return { ok: false, reason: 'inactive-user', clearCookie: true };
    }

    // B1: la fila raíz (id = familyId) marca el inicio de la familia. La limpieza nunca borra filas
    // de una familia viva; si aun así faltara, se falla cerrado (hay que volver a entrar).
    const root = await this.prisma.userSession.findUnique({
      where: { id: current.familyId },
      select: { createdAt: true },
    });
    if (!root) return { ok: false, reason: 'expired', clearCookie: true };
    const familyDeadline = root.createdAt.getTime() + REFRESH_FAMILY_MAX_MS;
    if (familyDeadline <= now.getTime()) return { ok: false, reason: 'expired', clearCookie: true };

    const nextId = randomUUID();
    const nextToken = this.newRefreshToken();
    const nextExpiresAt = new Date(Math.min(now.getTime() + REFRESH_TTL_MS, familyDeadline));
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.userSession.create({
          data: {
            id: nextId,
            userId: current.userId,
            familyId: current.familyId,
            refreshTokenHash: hashRefreshToken(nextToken),
            expiresAt: nextExpiresAt,
            userAgent: current.userAgent,
          },
        });
        // Condicional: si otra petición ya rotó (o revocó) esta fila, no se actualiza nada.
        // En PostgreSQL la segunda transacción espera al bloqueo de fila y reevalúa el WHERE.
        const claimed = await tx.userSession.updateMany({
          where: { id: current.id, rotatedAt: null, revokedAt: null },
          data: { rotatedAt: now, lastUsedAt: now, replacedById: nextId },
        });
        if (claimed.count !== 1) throw new RotationRaceLost();
      });
    } catch (error) {
      if (error instanceof RotationRaceLost) return { ok: false, reason: 'race', clearCookie: false };
      throw error;
    }

    const { id, email, status } = current.user;
    return {
      ok: true,
      user: { id, email, status },
      session: {
        accessToken: await this.signAccess(current.userId, nextId),
        refreshToken: nextToken,
        refreshExpiresAt: nextExpiresAt,
      },
    };
  }

  /** Logout: revoca la familia del refresh presentado (idempotente; desconocido = nada). */
  async revokeByRefreshToken(refreshToken: string): Promise<void> {
    const session = await this.prisma.userSession.findUnique({
      where: { refreshTokenHash: hashRefreshToken(refreshToken) },
      select: { familyId: true },
    });
    if (session) await this.revokeFamily(session.familyId);
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.userSession.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private newRefreshToken(): string {
    return randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
  }

  private signAccess(userId: string, sessionId: string) {
    // Solo `sub` y `sid`: el email no viaja en el token.
    return this.jwt.signAsync({ sub: userId, sid: sessionId });
  }
}
