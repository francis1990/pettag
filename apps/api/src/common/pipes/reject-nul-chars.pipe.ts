import { ArgumentMetadata, BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { findTextProblem, TEXT_PROBLEM_MESSAGES } from '../validation/text-safety';

/**
 * Rechaza con 400, en cuerpo, query y parámetros y antes de la validación:
 * NUL (PostgreSQL no lo admite), caracteres de control salvo \n y \t, surrogates sueltos
 * y objetos más profundos que MAX_INPUT_DEPTH (fail-closed: antes se ignoraban).
 */
@Injectable()
export class RejectNulCharsPipe implements PipeTransform {
  transform(value: unknown, metadata: ArgumentMetadata) {
    if (metadata.type !== 'custom') {
      const problem = findTextProblem(value);
      if (problem) throw new BadRequestException(TEXT_PROBLEM_MESSAGES[problem]);
    }
    return value;
  }
}
