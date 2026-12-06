import { registerDecorator, ValidationOptions } from 'class-validator';

/**
 * Tope de la contraseña en BYTES UTF-8 (S8). Con Argon2id no hay truncado: toda la contraseña
 * cuenta. El tope solo acota el trabajo por petición (DoS) y es holgado para frases de paso y
 * gestores de contraseñas (≥ 64 caracteres incluso con caracteres de 4 bytes). Se aplica igual en
 * registro y login; los hashes bcrypt heredados se verifican con la contraseña completa (ver
 * PasswordHasher.verify).
 */
export const MAX_PASSWORD_BYTES = 256;
export const PASSWORD_TOO_LONG_MESSAGE = `password must not exceed ${MAX_PASSWORD_BYTES} bytes (UTF-8)`;

export function MaxBytes(max: number, options?: ValidationOptions) {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'maxBytes',
      target: target.constructor,
      propertyName,
      options,
      validator: {
        validate: (value: unknown) => typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= max,
      },
    });
}
