import * as argon2 from '@node-rs/argon2';
import { DUMMY_PASSWORD_HASH, PasswordHasher } from './password-hasher';

// verify real, pero espiable: comprueba contra qué hash se verifica sin medir tiempos.
jest.mock('@node-rs/argon2', () => {
  const actual = jest.requireActual('@node-rs/argon2');
  return { ...actual, verify: jest.fn(actual.verify) };
});

// Argon2id real (≈ 20 ms por operación); margen para una máquina cargada o la caché fría.
jest.setTimeout(30_000);

describe('PasswordHasher (Argon2id)', () => {
  const hasher = new PasswordHasher();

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

  it('Argon2id con otros parámetros: válido pero pide rehash (solo si la contraseña es correcta)', async () => {
    const { hash, Algorithm } = await import('@node-rs/argon2');
    const weak = await hash('x-Clave-1', { algorithm: Algorithm.Argon2id, memoryCost: 8192, timeCost: 1, parallelism: 1 });
    await expect(hasher.verify('x-Clave-1', weak)).resolves.toEqual({ valid: true, needsRehash: true });
    await expect(hasher.verify('otra', weak)).resolves.toEqual({ valid: false, needsRehash: false });
  });

  it('bcrypt ya no se acepta: un hash $2b$ da inválido sin lanzar (ni con la contraseña correcta)', async () => {
    // bcrypt de 'Clave-Heredada-123' (coste 10), generado una vez con bcryptjs antes de retirarlo.
    const legacy = '$2b$10$0IO.FcwbSE8x/ufCQCFMcuEnICL/xLS8uqIkMaIe2ovoLUOgM2n8S';
    await expect(hasher.verify('Clave-Heredada-123', legacy)).resolves.toEqual({ valid: false, needsRehash: false });
  });

  it('hash mal formado o desconocido: inválido sin lanzar', async () => {
    await expect(hasher.verify('x', '$argon2id$roto')).resolves.toEqual({ valid: false, needsRehash: false });
    await expect(hasher.verify('x', '$argon2i$v=19$m=4096,t=3,p=1$c2FsdHNhbHQ$aGFzaA')).resolves.toEqual({
      valid: false,
      needsRehash: false,
    });
    await expect(hasher.verify('x', 'texto-plano')).resolves.toEqual({ valid: false, needsRehash: false });
    await expect(hasher.verify('x', '')).resolves.toEqual({ valid: false, needsRehash: false });
  });

  it('un formato desconocido hace el mismo trabajo que un hash real: verifica contra el ficticio', async () => {
    const verify = argon2.verify as jest.MockedFunction<typeof argon2.verify>;
    verify.mockClear();
    const legacy = '$2b$10$0IO.FcwbSE8x/ufCQCFMcuEnICL/xLS8uqIkMaIe2ovoLUOgM2n8S';
    await expect(hasher.verify('Clave-Heredada-123', legacy)).resolves.toEqual({ valid: false, needsRehash: false });
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify).toHaveBeenCalledWith(DUMMY_PASSWORD_HASH, 'Clave-Heredada-123');
  });
});
