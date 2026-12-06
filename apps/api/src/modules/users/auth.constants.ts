export const JWT_ALGORITHM = 'HS256' as const;
export const JWT_ISSUER = 'pettag-api';
export const JWT_AUDIENCE = 'pettag-web';
/** Vida del access token (JWT con `sub` y `sid`), que la SPA guarda solo en memoria. */
export const JWT_EXPIRES_IN = '15m';
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

/** Refresh opaco: 32 bytes aleatorios (256 bits) en base64url; en BD solo su SHA-256. */
export const REFRESH_TOKEN_BYTES = 32;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Caducidad deslizante (inactividad): cada rotación emite un refresh válido otros 14 días. */
export const REFRESH_TTL_MS = 14 * DAY_MS;
/**
 * Caducidad absoluta de la familia (B1): ningún refresh de un login vive más de 30 días desde ese
 * login, aunque se rote a diario. Después hay que volver a iniciar sesión.
 */
export const REFRESH_FAMILY_MAX_MS = 30 * DAY_MS;
/**
 * Gracia del refresh concurrente (B4 / QA N-06): un refresh ya rotado hace menos de 15 s cuyo
 * sucesor aún no se ha usado se trata como carrera (401 sin revocar), no como reutilización.
 */
export const REFRESH_REUSE_GRACE_MS = 15_000;

/**
 * Cookie del refresh. `__Secure-` obliga al navegador a exigir `Secure`; Path limitado a las
 * rutas de auth, así el navegador no la envía al resto de la API ni la ve la SPA (HttpOnly).
 */
export const REFRESH_COOKIE_NAME = '__Secure-pettag_rt';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';
