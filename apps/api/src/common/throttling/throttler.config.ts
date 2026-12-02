import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerModuleOptions } from '@nestjs/throttler';
import { createHash } from 'node:crypto';
import { parseLimit } from '../../config/env.validation';
import { AUTH_THROTTLE_KEY, AuthThrottleKind } from './auth-throttle.decorator';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const DEFAULT_GLOBAL_LIMIT = 120; // por IP y minuto
export const DEFAULT_LOGIN_LIMIT = 5; // por IP y minuto, y por email y minuto
export const DEFAULT_REGISTER_LIMIT = 3; // por IP y hora

const reflector = new Reflector();
const isNot = (kind: AuthThrottleKind) => (ctx: ExecutionContext) =>
  reflector.get<AuthThrottleKind | undefined>(AUTH_THROTTLE_KEY, ctx.getHandler()) !== kind;

/** Email normalizado (igual que UsersService) y acotado: la clave es su SHA-256. */
export function emailTracker(req: Record<string, any>): string {
  const email: unknown = req.body?.email;
  if (typeof email !== 'string' || email.length === 0 || email.length > 254) {
    // Sin email válido la petición acabará en 400; se cuenta por IP para no compartir cubo.
    return `no-email:${String(req.ip)}`;
  }
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

export interface ThrottleLimits {
  global: number;
  login: number;
  register: number;
}

export function limitsFromEnv(get: (name: string) => unknown): ThrottleLimits {
  return {
    global: parseLimit(get('THROTTLE_GLOBAL_LIMIT')) ?? DEFAULT_GLOBAL_LIMIT,
    login: parseLimit(get('THROTTLE_LOGIN_LIMIT')) ?? DEFAULT_LOGIN_LIMIT,
    register: parseLimit(get('THROTTLE_REGISTER_LIMIT')) ?? DEFAULT_REGISTER_LIMIT,
  };
}

/**
 * Almacén en memoria (D8: una sola instancia; con varias réplicas hay que pasar a Redis).
 * Los throttlers con nombre solo se aplican a los handlers marcados con @AuthThrottle.
 * La IP viene de req.ip, que depende de TRUST_PROXY (ver app.setup.ts).
 */
export function buildThrottlerOptions(limits: ThrottleLimits): ThrottlerModuleOptions {
  return {
    errorMessage: 'Demasiadas peticiones. Inténtalo de nuevo más tarde.',
    throttlers: [
      { name: 'default', ttl: MINUTE, limit: limits.global },
      { name: 'login-ip', ttl: MINUTE, limit: limits.login, skipIf: isNot('login') },
      {
        name: 'login-email',
        ttl: MINUTE,
        limit: limits.login,
        skipIf: isNot('login'),
        getTracker: emailTracker,
      },
      { name: 'register-ip', ttl: HOUR, limit: limits.register, skipIf: isNot('register') },
    ],
  };
}
