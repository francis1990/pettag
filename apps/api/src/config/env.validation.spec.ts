import { validateEnv } from './env.validation';

const valid = {
  JWT_SECRET: 'x'.repeat(48),
  DATABASE_URL: 'postgresql://u:p4ssw0rd-aleatoria@127.0.0.1:5432/db',
};

describe('validateEnv', () => {
  it('acepta una configuración válida', () => {
    expect(validateEnv({ ...valid })).toEqual(valid);
  });

  it('falla sin JWT_SECRET con un mensaje claro', () => {
    expect(() => validateEnv({ DATABASE_URL: valid.DATABASE_URL })).toThrow(
      /JWT_SECRET es obligatorio/,
    );
  });

  it('falla con JWT_SECRET vacío o solo espacios', () => {
    expect(() => validateEnv({ ...valid, JWT_SECRET: '' })).toThrow(/JWT_SECRET/);
    expect(() => validateEnv({ ...valid, JWT_SECRET: '   ' })).toThrow(/JWT_SECRET/);
  });

  it('falla con JWT_SECRET de menos de 32 bytes', () => {
    expect(() => validateEnv({ ...valid, JWT_SECRET: 'a'.repeat(31) })).toThrow(/32 bytes/);
  });

  it('cuenta bytes y no caracteres', () => {
    // 16 caracteres de 2 bytes = 32 bytes
    expect(() => validateEnv({ ...valid, JWT_SECRET: 'ñ'.repeat(16) })).not.toThrow();
  });

  it('rechaza el literal público antiguo y otros valores de ejemplo', () => {
    expect(() =>
      validateEnv({ ...valid, JWT_SECRET: 'development-only-secret-change-me' }),
    ).toThrow(/valor de ejemplo/);
    expect(() =>
      validateEnv({ ...valid, JWT_SECRET: `${'a'.repeat(30)}-change-me` }),
    ).toThrow(/valor de ejemplo/);
  });

  it('exige DATABASE_URL y rechaza contraseñas de ejemplo', () => {
    expect(() => validateEnv({ JWT_SECRET: valid.JWT_SECRET })).toThrow(/DATABASE_URL/);
    expect(() =>
      validateEnv({ ...valid, DATABASE_URL: 'postgresql://pettag:change-me@postgres:5432/pettag' }),
    ).toThrow(/DATABASE_URL/);
  });

  it('exige CORS_ORIGINS solo en producción', () => {
    expect(() => validateEnv({ ...valid, NODE_ENV: 'development' })).not.toThrow();
    expect(() => validateEnv({ ...valid, NODE_ENV: 'production' })).toThrow(/CORS_ORIGINS/);
    expect(() =>
      validateEnv({ ...valid, NODE_ENV: 'production', CORS_ORIGINS: 'https://app.example.com' }),
    ).not.toThrow();
  });

  it('agrega todos los errores y nunca incluye el valor del secreto', () => {
    const secret = 'corto-secreto-visible';
    try {
      validateEnv({ JWT_SECRET: secret });
      throw new Error('debía fallar');
    } catch (e) {
      const msg = (e as Error).message;
      expect(msg).toMatch(/JWT_SECRET/);
      expect(msg).toMatch(/DATABASE_URL/);
      expect(msg).not.toContain(secret);
    }
  });
});

describe('validateEnv: TRUST_PROXY y límites del throttler', () => {
  it('acepta TRUST_PROXY ausente, vacío y enteros 0..5', () => {
    for (const v of [undefined, '', '0', '1', '5']) {
      expect(() => validateEnv({ ...valid, TRUST_PROXY: v })).not.toThrow();
    }
  });

  it('rechaza true, listas, negativos y más de 5 saltos', () => {
    for (const v of ['true', 'loopback', '1,2', '-1', '6', '1.5', 'yes']) {
      expect(() => validateEnv({ ...valid, TRUST_PROXY: v })).toThrow(/TRUST_PROXY/);
    }
  });

  it('valida los límites THROTTLE_* (enteros positivos)', () => {
    expect(() =>
      validateEnv({ ...valid, THROTTLE_LOGIN_LIMIT: '10', THROTTLE_REGISTER_LIMIT: '5' }),
    ).not.toThrow();
    for (const v of ['0', 'abc', '-3', '1e3', '100001']) {
      expect(() => validateEnv({ ...valid, THROTTLE_GLOBAL_LIMIT: v })).toThrow(/THROTTLE_GLOBAL_LIMIT/);
    }
  });
});
