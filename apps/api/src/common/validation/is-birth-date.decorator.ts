import { isISO8601, registerDecorator, ValidationOptions } from 'class-validator';

export const MIN_BIRTH_DATE = new Date('1900-01-01T00:00:00.000Z');

/** Fecha ISO 8601 real del calendario (rechaza 2020-02-30), >= 1900-01-01 y no futura. */
export function isRealBirthDate(value: unknown, now: Date = new Date()): boolean {
  if (typeof value !== 'string' || !isISO8601(value, { strict: true, strictSeparator: true })) {
    return false;
  }
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date >= MIN_BIRTH_DATE && date <= now;
}

export function IsBirthDate(options?: ValidationOptions) {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'isBirthDate',
      target: target.constructor,
      propertyName,
      options: {
        message: 'birthDate must be a real date (ISO 8601), not in the future and not before 1900',
        ...options,
      },
      validator: { validate: (value: unknown) => isRealBirthDate(value) },
    });
}
