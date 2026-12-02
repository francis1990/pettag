// Validación del entorno al arrancar (ConfigModule.forRoot({ validate })).
// Sin dependencias nuevas. Los mensajes nombran la variable, nunca su valor.

const MIN_JWT_SECRET_BYTES = 32;
const KNOWN_PLACEHOLDERS = [
  'development-only-secret-change-me',
  'change-me',
  'changeme',
  'ci-only-not-a-real-secret',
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
  'THROTTLE_REGISTER_LIMIT',
] as const;

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const errors: string[] = [];
  const isProduction = config.NODE_ENV === 'production';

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
  }

  const databaseUrl = config.DATABASE_URL;
  if (!isNonEmpty(databaseUrl)) {
    errors.push('DATABASE_URL es obligatorio');
  } else if (isPlaceholder(databaseUrl)) {
    errors.push('DATABASE_URL contiene una contraseña de ejemplo conocida; define la real');
  }

  if (isProduction && !isNonEmpty(config.CORS_ORIGINS)) {
    errors.push('CORS_ORIGINS es obligatorio cuando NODE_ENV=production');
  }

  if (parseTrustProxy(config.TRUST_PROXY) === null) {
    errors.push(
      `TRUST_PROXY debe ser un entero entre 0 y ${MAX_TRUST_PROXY_HOPS} (saltos de proxy de confianza; 0 = desactivado)`,
    );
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
  return config;
}
