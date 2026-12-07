import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerModuleOptions } from '@nestjs/throttler';
import { createHash } from 'node:crypto';
import { parseLimit } from '../../config/env.validation';
import { AUTH_THROTTLE_KEY, AuthThrottleKind } from './auth-throttle.decorator';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * Límites por defecto (lote 4, revisados en B5 / QA N-09). Cada uno se puede cambiar con su
 * variable THROTTLE_* (ver env.validation.ts y .env.example):
 * - global: 120 por IP y minuto, en toda la API.
 * - login por email + IP: 5 por minuto. Es el límite estricto contra la fuerza bruta: el 6.º
 *   intento seguido contra una cuenta desde la misma IP da 429.
 * - login por IP: 30 por minuto, sea cual sea el email. Generoso para no bloquear a todos los
 *   usuarios que salen por la misma NAT; frena el relleno de credenciales desde una IP.
 * - login por email (todas las IP): 30 por hora. Tope contra la fuerza bruta distribuida. Un
 *   atacante que conozca el email ya no bloquea la cuenta con 5 intentos por minuto desde
 *   cualquier IP: necesita 31 en una hora (y el bloqueo dura como mucho esa hora).
 * - registro: 3 por IP y hora.
 * - refresh y logout: 60 por IP y minuto (la SPA hace uno al cargar y otro cada ~15 min).
 */
export const DEFAULT_LIMITS = {
  global: 120,
  login: 5,
  loginIp: 30,
  loginEmail: 30,
  register: 3,
  session: 60,
} as const;

const reflector = new Reflector();
const isNot = (kind: AuthThrottleKind) => (ctx: ExecutionContext) =>
  reflector.get<AuthThrottleKind | undefined>(AUTH_THROTTLE_KEY, ctx.getHandler()) !== kind;

/** SHA-256 del email normalizado (igual que UsersService), o null si no hay email utilizable. */
function emailKey(req: Record<string, any>): string | null {
  const email: unknown = req.body?.email;
  if (typeof email !== 'string' || email.length === 0 || email.length > 254) return null;
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

/** Clave del tope global por email (todas las IP). */
export function emailTracker(req: Record<string, any>): string {
  // Sin email válido la petición acabará en 400; se cuenta por IP para no compartir cubo.
  return emailKey(req) ?? `no-email:${String(req.ip)}`;
}

/** Clave del límite estricto: email + IP (B5). */
export function emailIpTracker(req: Record<string, any>): string {
  return `${emailKey(req) ?? 'no-email'}:${String(req.ip)}`;
}

export interface ThrottleLimits {
  global: number;
  /** Login por email + IP y minuto. */
  login: number;
  /** Login por IP y minuto (cualquier email). */
  loginIp: number;
  /** Login por email y hora (todas las IP). */
  loginEmail: number;
  register: number;
  /** Refresh y logout por IP y minuto. */
  session: number;
}

export function limitsFromEnv(get: (name: string) => unknown): ThrottleLimits {
  return {
    global: parseLimit(get('THROTTLE_GLOBAL_LIMIT')) ?? DEFAULT_LIMITS.global,
    login: parseLimit(get('THROTTLE_LOGIN_LIMIT')) ?? DEFAULT_LIMITS.login,
    loginIp: parseLimit(get('THROTTLE_LOGIN_IP_LIMIT')) ?? DEFAULT_LIMITS.loginIp,
    loginEmail: parseLimit(get('THROTTLE_LOGIN_EMAIL_LIMIT')) ?? DEFAULT_LIMITS.loginEmail,
    register: parseLimit(get('THROTTLE_REGISTER_LIMIT')) ?? DEFAULT_LIMITS.register,
    session: parseLimit(get('THROTTLE_SESSION_LIMIT')) ?? DEFAULT_LIMITS.session,
  };
}

/**
 * Almacén en memoria (D8: una sola instancia; con varias réplicas hay que pasar a Redis).
 * Los throttlers con nombre solo se aplican a los handlers marcados con @AuthThrottle.
 * La IP viene de req.ip, que depende de TRUST_PROXY (ver app.setup.ts). El bloqueo dura lo
 * mismo que la ventana de cada límite (blockDuration = ttl).
 */
export function buildThrottlerOptions(limits: ThrottleLimits): ThrottlerModuleOptions {
  return {
    errorMessage: 'Demasiadas peticiones. Inténtalo de nuevo más tarde.',
    throttlers: [
      { name: 'default', ttl: MINUTE, limit: limits.global },
      {
        name: 'login-email-ip',
        ttl: MINUTE,
        limit: limits.login,
        skipIf: isNot('login'),
        getTracker: emailIpTracker,
      },
      { name: 'login-ip', ttl: MINUTE, limit: limits.loginIp, skipIf: isNot('login') },
      {
        name: 'login-email',
        ttl: HOUR,
        limit: limits.loginEmail,
        skipIf: isNot('login'),
        getTracker: emailTracker,
      },
      { name: 'register-ip', ttl: HOUR, limit: limits.register, skipIf: isNot('register') },
      {
        name: 'session-ip',
        ttl: MINUTE,
        limit: limits.session,
        skipIf: isNot('session'),
        // Un solo cubo para refresh y logout (la clave por defecto incluye el handler).
        generateKey: (_ctx: ExecutionContext, tracker: string, name: string) => `${name}:${tracker}`,
      },
    ],
  };
}
