import { DUMMY_PASSWORD_HASH, PasswordHasher } from './password-hasher';

describe('PasswordHasher (Argon2id + bcrypt heredado)', () => {
  const hasher = new PasswordHasher();
  afterAll(() => hasher.onModuleDestroy());

  it('hashea con Argon2id m=19 MiB, t=2, p=1 y verifica', async () => {
    const hash = await hasher.hash('Clave-Aleatoria-123');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    await expect(hasher.verify('Clave-Aleatoria-123', hash)).resolves.toEqual({ valid: true, needsRehash: false });
    await expect(hasher.verify('otra', hash)).resolves.toEqual({ valid: false, needsRehash: false });
  });

  it('el hash ficticio usa los mismos parámetros y no coincide con nada razonable', async () => {
    expect(DUMMY_PASSWORD_HASH).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    await expect(hasher.verify('Clave-Aleatoria-123', DUMMY_PASSWORD_HASH)).resolves.toEqual({
      valid: false,
      needsRehash: false,
    });
  });

  it('bcrypt heredado: verifica y pide rehash', async () => {
    const legacy = await hasher.legacyBcryptHash('Clave-Aleatoria-123', 4);
    expect(legacy).toMatch(/^\$2[aby]\$04\$/);
    await expect(hasher.verify('Clave-Aleatoria-123', legacy)).resolves.toEqual({ valid: true, needsRehash: true });
    await expect(hasher.verify('otra', legacy)).resolves.toEqual({ valid: false, needsRehash: true });
  });

  it('S8: bcrypt heredado de más de 72 bytes entra con la contraseña completa, pero no pide rehash', async () => {
    const long = 'Aa1-' + 'ñ'.repeat(40); // 84 bytes; bcrypt usó solo los primeros 72
    const legacy = await hasher.legacyBcryptHash(long, 4);
    await expect(hasher.verify(long, legacy)).resolves.toEqual({ valid: true, needsRehash: false });
    // Semántica bcrypt de siempre: lo que pase del byte 72 no se comprueba.
    const variant = Buffer.from(long).subarray(0, 72).toString() + 'otra-cola';
    await expect(hasher.verify(variant, legacy)).resolves.toEqual({ valid: true, needsRehash: false });
    // B3: los 72 primeros bytes exactos también verifican (bcrypt trunca), pero NO piden rehash.
    const prefix72 = Buffer.from(long).subarray(0, 72).toString();
    expect(Buffer.byteLength(prefix72)).toBe(72);
    await expect(hasher.verify(prefix72, legacy)).resolves.toEqual({ valid: true, needsRehash: false });
  });

  it('B3: el rehash solo se pide con menos de 72 bytes (71 sí; 72 justos no, es ambiguo)', async () => {
    const exact = 'Aa1-' + 'x'.repeat(68);
    const legacy72 = await hasher.legacyBcryptHash(exact, 4);
    await expect(hasher.verify(exact, legacy72)).resolves.toEqual({ valid: true, needsRehash: false });
    const short = 'Aa1-' + 'x'.repeat(67);
    const legacy71 = await hasher.legacyBcryptHash(short, 4);
    await expect(hasher.verify(short, legacy71)).resolves.toEqual({ valid: true, needsRehash: true });
  });

  it('Argon2id con otros parámetros: válido pero pide rehash', async () => {
    const { hash, Algorithm } = await import('@node-rs/argon2');
    const weak = await hash('x-Clave-1', { algorithm: Algorithm.Argon2id, memoryCost: 8192, timeCost: 1, parallelism: 1 });
    await expect(hasher.verify('x-Clave-1', weak)).resolves.toEqual({ valid: true, needsRehash: true });
  });

  it('hash mal formado o desconocido: inválido sin lanzar', async () => {
    await expect(hasher.verify('x', '$argon2id$roto')).resolves.toEqual({ valid: false, needsRehash: false });
    await expect(hasher.verify('x', 'texto-plano')).resolves.toEqual({ valid: false, needsRehash: false });
    await expect(hasher.verify('x', '')).resolves.toEqual({ valid: false, needsRehash: false });
  });

  it('tras cerrarse crea otro worker de bcrypt en la siguiente llamada', async () => {
    await hasher.onModuleDestroy();
    const legacy = await hasher.legacyBcryptHash('x', 4);
    await expect(hasher.verify('x', legacy)).resolves.toMatchObject({ valid: true });
  });
});
