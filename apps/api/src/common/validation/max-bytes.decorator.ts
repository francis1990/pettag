import { registerDecorator, ValidationOptions } from 'class-validator';

/** bcrypt solo usa los primeros 72 BYTES de la contraseña; se cuenta en UTF-8, no en caracteres. */
export const MAX_PASSWORD_BYTES = 72;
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
