export const JWT_ALGORITHM = 'HS256' as const;
export const JWT_ISSUER = 'pettag-api';
export const JWT_AUDIENCE = 'pettag-web';
/** Vida del access token (JWT con `sub` y `sid`), que la SPA guarda solo en memoria. */
export const JWT_EXPIRES_IN = '15m';
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

/** Refresh opaco: 32 bytes aleatorios (256 bits) en base64url; en BD solo su SHA-256. */
export const REFRESH_TOKEN_BYTES = 32;
/** Caducidad deslizante: cada rotación emite un refresh válido otros 14 días. */
export const REFRESH_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Cookie del refresh. `__Secure-` obliga al navegador a exigir `Secure`; Path limitado a las
 * rutas de auth, así el navegador no la envía al resto de la API ni la ve la SPA (HttpOnly).
 */
export const REFRESH_COOKIE_NAME = '__Secure-pettag_rt';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';
