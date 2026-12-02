import { BadRequestException } from '@nestjs/common';

// Comprobaciones de seguridad sobre texto de entrada (cuerpo, query, parámetros).
// Se rechaza (no se normaliza en silencio) lo que PostgreSQL o los logs no deben recibir.

export const MAX_INPUT_DEPTH = 20;

export type TextProblem = 'nul' | 'invalid' | 'depth';

// Surrogate suelto: alto sin bajo detrás, o bajo sin alto delante.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
// Controles C0 y C1 salvo \t (09) y \n (0A). NUL se informa aparte.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0001-\u0008\u000B-\u001F\u007F-\u009F]/;

export function checkString(value: string): TextProblem | null {
  if (value.includes('\u0000')) return 'nul';
  if (CONTROL.test(value) || LONE_SURROGATE.test(value)) return 'invalid';
  return null;
}

/** Recorre cadenas, claves y anidados. Más profundidad que MAX_INPUT_DEPTH = 'depth'. */
export function findTextProblem(value: unknown, depth = 0): TextProblem | null {
  if (typeof value === 'string') return checkString(value);
  if (value === null || typeof value !== 'object') return null;
  if (depth >= MAX_INPUT_DEPTH) return 'depth';
  if (Array.isArray(value)) {
    for (const item of value) {
      const problem = findTextProblem(item, depth + 1);
      if (problem) return problem;
    }
    return null;
  }
  for (const [key, item] of Object.entries(value)) {
    const problem = checkString(key) ?? findTextProblem(item, depth + 1);
    if (problem) return problem;
  }
  return null;
}

export const TEXT_PROBLEM_MESSAGES: Record<TextProblem, string> = {
  nul: 'Los textos no pueden contener el carácter nulo (\\u0000).',
  invalid:
    'Los textos no pueden contener caracteres de control (salvo salto de línea y tabulación) ni surrogates sueltos.',
  depth: 'La solicitud supera la profundidad máxima permitida.',
};

/** 400 con `code` propio: el filtro conserva su mensaje (los 400 sin `code` se tratan como del parser). */
export const textProblemException = (problem: TextProblem) =>
  new BadRequestException({ code: 'INVALID_TEXT', message: TEXT_PROBLEM_MESSAGES[problem] });
