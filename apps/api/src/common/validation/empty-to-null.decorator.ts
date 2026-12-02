import { Transform } from 'class-transformer';

/** Cadena vacía o de solo espacios → null (vaciar el campo), igual que en los opcionales de texto. */
export const EmptyToNull = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() === '' ? null : value,
  );
