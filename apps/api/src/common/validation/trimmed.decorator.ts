import { Transform } from 'class-transformer';

/** Recorta espacios de los extremos si el valor es una cadena; otros tipos pasan intactos. */
export const Trimmed = () =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));
