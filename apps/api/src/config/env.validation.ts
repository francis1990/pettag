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

  if (errors.length > 0) {
    throw new Error(
      `Configuración de entorno inválida:\n${errors.map((e) => `  - ${e}`).join('\n')}`,
    );
  }
  return config;
}
