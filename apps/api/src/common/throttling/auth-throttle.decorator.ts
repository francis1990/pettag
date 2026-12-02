import { SetMetadata } from '@nestjs/common';

export const AUTH_THROTTLE_KEY = 'pettag:auth-throttle';
export type AuthThrottleKind = 'login' | 'register';

/** Marca un handler para los límites estrictos de /auth/* (ver throttler.config.ts). */
export const AuthThrottle = (kind: AuthThrottleKind) => SetMetadata(AUTH_THROTTLE_KEY, kind);
