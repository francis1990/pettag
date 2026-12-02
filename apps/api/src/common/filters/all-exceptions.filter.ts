import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { Prisma } from '../../../generated/prisma/client';

/** Formato estándar de error (spec §7). */
export interface ErrorBody {
  code: string;
  message: string;
  requestId: string;
  details: Record<string, unknown>;
}

interface Mapped {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

const STATUS_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  429: 'TOO_MANY_REQUESTS',
};

const GENERIC_500: Mapped = {
  status: HttpStatus.INTERNAL_SERVER_ERROR,
  code: 'INTERNAL_ERROR',
  message: 'Error interno del servidor.',
};

export function mapPrismaError(code: string): Mapped | null {
  switch (code) {
    case 'P2002':
      return { status: 409, code: 'UNIQUE_VIOLATION', message: 'El recurso ya existe.' };
    case 'P2003':
      return {
        status: 404,
        code: 'REFERENCED_RESOURCE_NOT_FOUND',
        message: 'Un recurso referenciado no existe.',
      };
    case 'P2025':
      return { status: 404, code: 'NOT_FOUND', message: 'El recurso no existe.' };
    case 'P2034':
      return { status: 409, code: 'WRITE_CONFLICT', message: 'Conflicto de escritura; reintenta.' };
    case 'P2000': // valor demasiado largo para la columna
    case 'P2006': // valor inválido para el campo
    case 'P2007': // validación de datos
    case 'P2020': // valor fuera de rango
    case 'P2033': // número demasiado grande
      return { status: 400, code: 'INVALID_INPUT', message: 'Datos de entrada inválidos.' };
    default:
      return null;
  }
}

function fromHttpException(exception: HttpException): Mapped {
  const status = exception.getStatus();
  const response = exception.getResponse();
  let code = STATUS_CODES[status] ?? 'HTTP_ERROR';
  let message = exception.message;
  let details: Record<string, unknown> | undefined;

  if (typeof response === 'object' && response !== null) {
    const body = response as { code?: unknown; message?: unknown };
    if (typeof body.code === 'string') code = body.code;
    if (Array.isArray(body.message)) {
      // Errores de class-validator: se conservan como lista en `details`.
      const errors = body.message.filter((m): m is string => typeof m === 'string');
      message = errors.join(', ');
      details = { errors };
      if (status === 400 && code === 'BAD_REQUEST') code = 'VALIDATION_ERROR';
    } else if (typeof body.message === 'string') {
      message = body.message;
    }
  }
  return { status, code, message, details };
}

/** Errores con `status`/`statusCode` 4xx de Express o body-parser (JSON mal formado, 413...). */
function fromHttpError(error: unknown): Mapped | null {
  if (typeof error !== 'object' || error === null) return null;
  const e = error as { status?: unknown; statusCode?: unknown; expose?: unknown };
  const status = typeof e.status === 'number' ? e.status : e.statusCode;
  if (typeof status !== 'number' || status < 400 || status > 499) return null;
  const messages: Record<number, string> = {
    400: 'Solicitud mal formada.',
    413: 'El cuerpo de la solicitud es demasiado grande.',
    415: 'Tipo de contenido no soportado.',
  };
  return {
    status,
    code: STATUS_CODES[status] ?? 'HTTP_ERROR',
    message: messages[status] ?? 'Solicitud inválida.',
  };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();
    const requestId = randomUUID();

    let mapped: Mapped;
    let prismaCode: string | undefined;

    if (exception instanceof HttpException) {
      mapped = fromHttpException(exception);
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      prismaCode = exception.code;
      mapped = mapPrismaError(exception.code) ?? GENERIC_500;
    } else if (exception instanceof Prisma.PrismaClientValidationError) {
      // Su mensaje incluye los argumentos de la consulta: nunca se devuelve ni se registra.
      mapped = { status: 400, code: 'INVALID_INPUT', message: 'Datos de entrada inválidos.' };
    } else {
      mapped = fromHttpError(exception) ?? GENERIC_500;
    }

    if (mapped.status >= 500) this.logFailure(exception, mapped, request, requestId, prismaCode);

    const body: ErrorBody = {
      code: mapped.code,
      message: mapped.message,
      requestId,
      details: mapped.details ?? {},
    };
    if (response.headersSent) return;
    response.status(mapped.status).setHeader('X-Request-Id', requestId).json(body);
  }

  /**
   * Registra solo metadatos: id, método, ruta (sin query), clase de error, código Prisma y
   * marcos de pila. NUNCA el mensaje del error (puede contener argumentos y datos personales).
   */
  private logFailure(
    exception: unknown,
    mapped: Mapped,
    request: Request,
    requestId: string,
    prismaCode?: string,
  ) {
    const name = exception instanceof Error ? exception.constructor.name : typeof exception;
    // eslint-disable-next-line no-control-regex
    const path = String(request.path ?? '').replace(/[\u0000-\u001f\u007f]/g, '?').slice(0, 200);
    const frames =
      exception instanceof Error && exception.stack
        ? exception.stack
            .split('\n')
            .filter((l) => l.trimStart().startsWith('at '))
            .slice(0, 8)
            .join('\n')
        : '';
    this.logger.error(
      `requestId=${requestId} ${request.method} ${path} -> ${mapped.status} ${mapped.code} error=${name}` +
        (prismaCode ? ` prisma=${prismaCode}` : '') +
        (frames ? `\n${frames}` : ''),
    );
  }
}
