import { PasswordHasher } from './password-hasher';

describe('PasswordHasher (worker thread)', () => {
  const hasher = new PasswordHasher();
  afterAll(() => hasher.onModuleDestroy());

  it('hash y compare coinciden y distinguen contraseñas', async () => {
    const hash = await hasher.hash('Clave-Aleatoria-123', 4);
    expect(hash).toMatch(/^\$2[aby]\$04\$/);
    await expect(hasher.compare('Clave-Aleatoria-123', hash)).resolves.toBe(true);
    await expect(hasher.compare('otra', hash)).resolves.toBe(false);
  });

  it('tras cerrarse crea otro worker en la siguiente llamada', async () => {
    await hasher.onModuleDestroy();
    const hash = await hasher.hash('x', 4);
    await expect(hasher.compare('x', hash)).resolves.toBe(true);
  });
});
