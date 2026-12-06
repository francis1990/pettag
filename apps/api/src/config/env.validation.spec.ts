import { validateEnv } from './env.validation';

const valid = {
  JWT_SECRET: 'Zq7!fK2#vB9$mN4&pL1^wR8*tY5(hJ3)gX6aSd',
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
    // 16 caracteres distintos de 2 bytes = 32 bytes
    expect(() => validateEnv({ ...valid, JWT_SECRET: 'ñáéíóúüçßøåæœðþłżźćńśąęĳ'.slice(0, 16) })).not.toThrow();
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

  it('SESSION_CLEANUP_ENABLED: solo true o false (por defecto, activada)', () => {
    for (const v of ['true', 'false', 'TRUE', ' false ', '']) {
      expect(() => validateEnv({ ...valid, SESSION_CLEANUP_ENABLED: v })).not.toThrow();
    }
    for (const v of ['0', '1', 'yes', 'off', 'falso']) {
      expect(() => validateEnv({ ...valid, SESSION_CLEANUP_ENABLED: v })).toThrow(/SESSION_CLEANUP_ENABLED/);
    }
  });

  it('B5 / N-09: valida también THROTTLE_LOGIN_IP_LIMIT, THROTTLE_LOGIN_EMAIL_LIMIT y THROTTLE_SESSION_LIMIT', () => {
    const names = ['THROTTLE_LOGIN_IP_LIMIT', 'THROTTLE_LOGIN_EMAIL_LIMIT', 'THROTTLE_SESSION_LIMIT'];
    for (const name of names) {
      expect(() => validateEnv({ ...valid, [name]: '40' })).not.toThrow();
      for (const v of ['0', 'abc', '100001']) {
        expect(() => validateEnv({ ...valid, [name]: v })).toThrow(new RegExp(name));
      }
    }
  });
});

describe('validateEnv: endurecimiento (Security N-A)', () => {
  const prod = {
    ...valid,
    NODE_ENV: 'production',
    CORS_ORIGINS: 'https://app.example.com',
    DATABASE_URL: 'postgresql://pettag:Pw-9x7Kq2@db:5432/pettag',
  };

  it('rechaza el secreto de CI y cualquier valor con prefijo ci-only', () => {
    for (const s of [
      'ci-only-fictitious-jwt-secret-0123456789abcdef',
      'CI-ONLY-fictitious-jwt-secret-0123456789abcdef',
      'ci-only-not-a-real-secret-0123456789abcdef',
    ]) {
      expect(() => validateEnv({ ...valid, JWT_SECRET: s })).toThrow(/valor de ejemplo/);
    }
  });

  it('rechaza secretos largos pero de muy poca variedad', () => {
    for (const s of ['a'.repeat(32), '0'.repeat(40), 'passwordpassword'.repeat(3), 'abababababababababababababababab', 'abcdefghijk'.repeat(5)]) {
      expect(() => validateEnv({ ...valid, JWT_SECRET: s })).toThrow(/repetitivo/);
    }
    expect(() => validateEnv({ ...valid, JWT_SECRET: 'abcdefghijkl'.repeat(3) })).not.toThrow();
  });

  it('acepta un secreto generado con openssl rand -base64 48', () => {
    // 48 bytes aleatorios en base64 (valor de esta prueba, no es de ningún entorno)
    expect(() =>
      validateEnv({ ...valid, JWT_SECRET: 'kP3v+Zx9QmT0aW7yB2nLr5HcJdUe8sFgXo1iVtYb4MqNpAkE6wRhSj/zDlCf0uG2' }),
    ).not.toThrow();
  });

  it('normaliza NODE_ENV: Production / " PRODUCTION " exigen CORS_ORIGINS y devuelven "production"', () => {
    for (const v of ['Production', 'PRODUCTION', ' production ']) {
      expect(() => validateEnv({ ...valid, NODE_ENV: v })).toThrow(/CORS_ORIGINS es obligatorio/);
      expect(validateEnv({ ...prod, NODE_ENV: v }).NODE_ENV).toBe('production');
    }
    expect(validateEnv({ ...valid, NODE_ENV: 'Development' }).NODE_ENV).toBe('development');
  });

  it('en producción rechaza "*" y orígenes localhost/127.0.0.1 en CORS_ORIGINS', () => {
    for (const v of [
      '*',
      'http://localhost:5173',
      'https://app.example.com,http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://[::1]:5173',
      'http://app.localhost',
      'HTTP://LOCALHOST',
      'https://app.example.com, *',
    ]) {
      expect(() => validateEnv({ ...prod, CORS_ORIGINS: v })).toThrow(/CORS_ORIGINS/);
    }
  });

  it('en producción exige orígenes http(s) bien formados; en desarrollo se permite localhost', () => {
    for (const v of ['app.example.com', 'https://app.example.com/ruta', ',', 'ftp://x.example.com']) {
      expect(() => validateEnv({ ...prod, CORS_ORIGINS: v })).toThrow(/CORS_ORIGINS/);
    }
    expect(() =>
      validateEnv({ ...prod, CORS_ORIGINS: 'https://a.example.com, https://b.example.com:8443' }),
    ).not.toThrow();
    expect(() => validateEnv({ ...valid, CORS_ORIGINS: 'http://localhost:5173' })).not.toThrow();
    expect(() => validateEnv({ ...valid, NODE_ENV: 'development', CORS_ORIGINS: '*' })).not.toThrow();
  });

  it('en producción rechaza postgres:postgres en DATABASE_URL (también codificada o con mayúsculas)', () => {
    for (const u of [
      'postgresql://postgres:postgres@db:5432/pettag',
      'postgresql://Postgres:POSTGRES@db:5432/pettag',
      'postgresql://postgres:%70ostgres@db:5432/pettag',
    ]) {
      expect(() => validateEnv({ ...prod, DATABASE_URL: u })).toThrow(/postgres:postgres/);
    }
    // fuera de producción se permite (BD local de desarrollo) y otras contraseñas pasan siempre
    expect(() => validateEnv({ ...valid, DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/t' })).not.toThrow();
    expect(() => validateEnv({ ...prod, DATABASE_URL: 'postgresql://postgres:Otra-9x7Kq2@db:5432/t' })).not.toThrow();
  });

  it('los mensajes nunca incluyen el valor de CORS_ORIGINS ni de DATABASE_URL', () => {
    try {
      validateEnv({ ...prod, CORS_ORIGINS: 'http://secreto-interno.localhost', DATABASE_URL: 'postgresql://postgres:postgres@db-interna-x/d' });
      throw new Error('no lanzó');
    } catch (e) {
      const msg = (e as Error).message;
      expect(msg).not.toContain('secreto-interno');
      expect(msg).not.toContain('db-interna-x');
    }
  });
});
