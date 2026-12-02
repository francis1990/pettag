import { ArgumentMetadata, BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

const MAX_DEPTH = 20;

function containsNul(value: unknown, depth = 0): boolean {
  if (typeof value === 'string') return value.includes('\u0000');
  if (depth > MAX_DEPTH || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((v) => containsNul(v, depth + 1));
  return Object.entries(value).some(([k, v]) => k.includes('\u0000') || containsNul(v, depth + 1));
}

/**
 * PostgreSQL no admite el carácter NUL (0x00) en texto. Se rechaza en cuerpo, query y
 * parámetros antes de llegar a la validación o a la base de datos.
 */
@Injectable()
export class RejectNulCharsPipe implements PipeTransform {
  transform(value: unknown, metadata: ArgumentMetadata) {
    if (metadata.type !== 'custom' && containsNul(value)) {
      throw new BadRequestException('Los textos no pueden contener el carácter nulo (\\u0000).');
    }
    return value;
  }
}
