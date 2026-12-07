// Validación del entorno al arrancar (ConfigModule.forRoot({ validate })).
// Sin dependencias nuevas. Los mensajes nombran la variable, nunca su valor.

const MIN_JWT_SECRET_BYTES = 32;
// Un secreto de 32 bytes con muy pocos símbolos distintos ('aaaa…', '0000…', 'passwordpassword…')
// es débil aunque cumpla la longitud. `openssl rand -base64 48` da ~40 distintos.
const MIN_DISTINCT_SECRET_CHARS = 12;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '::1']);
const KNOWN_PLACEHOLDERS = [
  'development-only-secret-change-me',
  'change-me',
  'changeme',
  'ci-only',
  'reemplazar_con',
];

function isPlaceholder(value: string): boolean {
  const lower = value.toLowerCase();
  return KNOWN_PLACEHOLDERS.some((p) => lower.includes(p));
}

function isNonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Saltos de proxy de confianza (0 = desactivado, valor por defecto). */
export const MAX_TRUST_PROXY_HOPS = 5;

/**
 * TRUST_PROXY: número de proxys de confianza delante de la API (p. ej. 1 con Nginx).
 * Solo se aceptan enteros 0..5; `true` y las listas de IP se rechazan a propósito
 * (confiar en cualquier X-Forwarded-For permite falsear la IP y evadir el rate limit).
 */
export function parseTrustProxy(value: unknown): number | null {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    return 0;
  }
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) return null;
  const hops = Number(value.trim());
  return hops <= MAX_TRUST_PROXY_HOPS ? hops : null;
}

/**
 * Interruptor true/false (sin distinguir mayúsculas). undefined si no está definido; null si el
 * valor no es válido (validateEnv lo rechaza al arrancar).
 */
export function parseFlag(value: unknown): boolean | undefined | null {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    return undefined;
  }
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (v === 'true') return true;
  if (v === 'false') return false;
  return null;
}

const MAX_THROTTLE_LIMIT = 100_000;

/** Entero positivo opcional; devuelve null si está definido pero es inválido. */
export function parseLimit(value: unknown): number | undefined | null {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    return undefined;
  }
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) return null;
  const n = Number(value.trim());
  return n >= 1 && n <= MAX_THROTTLE_LIMIT ? n : null;
}

export const THROTTLE_ENV_VARS = [
  'THROTTLE_GLOBAL_LIMIT',
  'THROTTLE_LOGIN_LIMIT',
  'THROTTLE_LOGIN_IP_LIMIT',
  'THROTTLE_LOGIN_EMAIL_LIMIT',
  'THROTTLE_REGISTER_LIMIT',
  'THROTTLE_SESSION_LIMIT',
] as const;

/** Origen por defecto fuera de producción (servidor de desarrollo de Vite). */
export const DEFAULT_DEV_CORS_ORIGIN = 'http://localhost:5173';

/**
 * Lista de orígenes permitidos (CORS y comprobación de Origin en /auth/refresh y /auth/logout).
 * En producción CORS_ORIGINS es obligatorio (validateEnv); fuera de ella se usa el de Vite.
 */
export function parseCorsOrigins(raw: unknown): string[] {
  const value = typeof raw === 'string' && raw.trim() !== '' ? raw : DEFAULT_DEV_CORS_ORIGIN;
  return value
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

function isLocalOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return LOCAL_HOSTS.has(host) || host.endsWith('.localhost');
  } catch {
    return false;
  }
}

/** Orígenes de CORS_ORIGINS no válidos en producción (sin citar su valor). */
function corsProblems(raw: string): string[] {
  const problems: string[] = [];
  const origins = raw.split(',').map((o) => o.trim()).filter(Boolean);
  if (origins.length === 0) problems.push('CORS_ORIGINS no contiene ningún origen');
  if (origins.includes('*')) problems.push('CORS_ORIGINS no puede ser "*" en producción');
  if (origins.some((o) => o !== '*' && isLocalOrigin(o))) {
    problems.push('CORS_ORIGINS no puede incluir localhost ni 127.0.0.1 en producción');
  }
  if (origins.some((o) => o !== '*' && !/^https?:\/\/[^/\s]+$/i.test(o))) {
    problems.push('CORS_ORIGINS debe ser una lista de orígenes http(s)://host[:puerto] sin ruta');
  }
  return problems;
}

/** Credenciales de DATABASE_URL: usuario y contraseña (decodificados), o null si no es una URL. */
function dbCredentials(url: string): { user: string; password: string } | null {
  try {
    const u = new URL(url);
    return { user: decodeURIComponent(u.username), password: decodeURIComponent(u.password) };
  } catch {
    return null;
  }
}

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const errors: string[] = [];
  // NODE_ENV se compara normalizado: 'Production' o ' production ' también cuentan como producción.
  const nodeEnv = typeof config.NODE_ENV === 'string' ? config.NODE_ENV.trim().toLowerCase() : '';
  const isProduction = nodeEnv === 'production';

  const jwtSecret = config.JWT_SECRET;
  if (!isNonEmpty(jwtSecret)) {
    errors.push(
      'JWT_SECRET es obligatorio. Genera uno con: openssl rand -base64 48',
    );
  } else if (Buffer.byteLength(jwtSecret, 'utf8') < MIN_JWT_SECRET_BYTES) {
    errors.push(
      `JWT_SECRET debe tener al menos ${MIN_JWT_SECRET_BYTES} bytes. Genera uno con: openssl rand -base64 48`,
    );
  } else if (isPlaceholder(jwtSecret)) {
    errors.push('JWT_SECRET contiene un valor de ejemplo conocido; genera uno propio');
  } else if (new Set(jwtSecret).size < MIN_DISTINCT_SECRET_CHARS) {
    errors.push(
      `JWT_SECRET es demasiado repetitivo (menos de ${MIN_DISTINCT_SECRET_CHARS} caracteres distintos). Genera uno con: openssl rand -base64 48`,
    );
  }

  const databaseUrl = config.DATABASE_URL;
  if (!isNonEmpty(databaseUrl)) {
    errors.push('DATABASE_URL es obligatorio');
  } else if (isPlaceholder(databaseUrl)) {
    errors.push('DATABASE_URL contiene una contraseña de ejemplo conocida; define la real');
  }

  if (isProduction) {
    if (!isNonEmpty(config.CORS_ORIGINS)) {
      errors.push('CORS_ORIGINS es obligatorio cuando NODE_ENV=production');
    } else {
      errors.push(...corsProblems(config.CORS_ORIGINS));
    }
    const creds = isNonEmpty(databaseUrl) ? dbCredentials(databaseUrl) : null;
    if (creds && creds.user.toLowerCase() === 'postgres' && creds.password.toLowerCase() === 'postgres') {
      errors.push('DATABASE_URL usa las credenciales por defecto postgres:postgres en producción');
    }
  }

  if (parseTrustProxy(config.TRUST_PROXY) === null) {
    errors.push(
      `TRUST_PROXY debe ser un entero entre 0 y ${MAX_TRUST_PROXY_HOPS} (saltos de proxy de confianza; 0 = desactivado)`,
    );
  }
  if (parseFlag(config.SESSION_CLEANUP_ENABLED) === null) {
    errors.push('SESSION_CLEANUP_ENABLED debe ser true o false (limpieza diaria de user_sessions)');
  }
  for (const name of THROTTLE_ENV_VARS) {
    if (parseLimit(config[name]) === null) {
      errors.push(`${name} debe ser un entero entre 1 y ${MAX_THROTTLE_LIMIT}`);
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `Configuración de entorno inválida:\n${errors.map((e) => `  - ${e}`).join('\n')}`,
    );
  }
  return { ...config, ...(typeof config.NODE_ENV === 'string' ? { NODE_ENV: nodeEnv } : {}) };
}
