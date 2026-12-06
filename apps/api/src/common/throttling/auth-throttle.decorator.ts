import { SetMetadata } from '@nestjs/common';

export const AUTH_THROTTLE_KEY = 'pettag:auth-throttle';
/** `session`: /auth/refresh y /auth/logout. */
export type AuthThrottleKind = 'login' | 'register' | 'session';

/** Marca un handler para los límites estrictos de /auth/* (ver throttler.config.ts). */
export const AuthThrottle = (kind: AuthThrottleKind) => SetMetadata(AUTH_THROTTLE_KEY, kind);
