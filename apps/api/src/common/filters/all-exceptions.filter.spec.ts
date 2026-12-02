import { ArgumentsHost, BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AllExceptionsFilter, mapPrismaError } from './all-exceptions.filter';

function run(exception: unknown) {
  const filter = new AllExceptionsFilter();
  const json = jest.fn();
  const headers: Record<string, string> = {};
  const response: Record<string, unknown> = { headersSent: false, json };
  const status = jest.fn(() => response);
  response.status = status;
  response.setHeader = (k: string, v: string) => {
    headers[k] = v;
    return response;
  };
  const request = { method: 'POST', path: '/api/v1/pets', query: { email: 'ana@example.com' } };
  const host = {
    switchToHttp: () => ({ getResponse: () => response, getRequest: () => request }),
  } as unknown as ArgumentsHost;
  filter.catch(exception, host);
  return {
    status: (status.mock.calls[0] as unknown as [number])[0],
    body: json.mock.calls[0][0] as Record<string, unknown>,
    headers,
  };
}

const UUID_RE = /^[0-9a-f-]{36}$/;
const known = (code: string, message = 'Invalid `prisma.user.create()` args: email=ana@example.com') =>
  new Prisma.PrismaClientKnownRequestError(message, { code, clientVersion: 'test' });

describe('AllExceptionsFilter', () => {
  let errorSpy: jest.SpyInstance;
  beforeEach(() => {
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => errorSpy.mockRestore());

  it.each([
    ['P2002', 409, 'UNIQUE_VIOLATION'],
    ['P2003', 404, 'REFERENCED_RESOURCE_NOT_FOUND'],
    ['P2025', 404, 'NOT_FOUND'],
    ['P2000', 400, 'INVALID_INPUT'],
    ['P2020', 400, 'INVALID_INPUT'],
    ['P2033', 400, 'INVALID_INPUT'],
    ['P2034', 409, 'WRITE_CONFLICT'],
  ])('Prisma %s → %i %s', (prismaCode, status, code) => {
    const r = run(known(prismaCode));
    expect(r.status).toBe(status);
    expect(r.body.code).toBe(code);
    expect(errorSpy).not.toHaveBeenCalled(); // 4xx no se registran como error
  });

  it('formato estándar con requestId (UUID) y cabecera X-Request-Id; sin datos del error', () => {
    const r = run(known('P2002'));
    expect(Object.keys(r.body).sort()).toEqual(['code', 'details', 'message', 'requestId']);
    expect(r.body.requestId).toMatch(UUID_RE);
    expect(r.headers['X-Request-Id']).toBe(r.body.requestId);
    expect(JSON.stringify(r.body)).not.toContain('ana@example.com');
  });

  it('PrismaClientValidationError → 400 sin volcar sus argumentos', () => {
    const r = run(
      new Prisma.PrismaClientValidationError('Argument name: "Rex privado" invalid', {
        clientVersion: 'test',
      }),
    );
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toContain('Rex privado');
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('código Prisma desconocido y errores genéricos → 500 genérico', () => {
    expect(mapPrismaError('P9999')).toBeNull();
    const r = run(known('P9999'));
    expect(r.status).toBe(500);
    expect(r.body.code).toBe('INTERNAL_ERROR');
    const r2 = run(new Error('secreto: clave=abc123'));
    expect(r2.status).toBe(500);
    expect(JSON.stringify(r2.body)).not.toContain('abc123');
  });

  it('el log de un 500 lleva requestId, clase y código Prisma, pero NO el mensaje ni datos', () => {
    const r = run(known('P9999', 'datos privados: ana@example.com / Rex'));
    const logged = String(errorSpy.mock.calls[0][0]);
    expect(logged).toContain(`requestId=${r.body.requestId as string}`);
    expect(logged).toContain('PrismaClientKnownRequestError');
    expect(logged).toContain('prisma=P9999');
    expect(logged).not.toContain('ana@example.com');
    expect(logged).not.toContain('Rex');
    expect(logged).not.toContain('email='); // la query string no se registra
  });

  it('HttpException: conserva el status y el code propio; errores de validación van a details', () => {
    const nf = run(new NotFoundException({ code: 'PET_NOT_FOUND', message: 'Pet not found' }));
    expect(nf.status).toBe(404);
    expect(nf.body.code).toBe('PET_NOT_FOUND');
    expect(nf.body.message).toBe('Pet not found');

    const v = run(new BadRequestException({ message: ['name should not be empty', 'x bad'] }));
    expect(v.status).toBe(400);
    expect(v.body.code).toBe('VALIDATION_ERROR');
    expect(typeof v.body.message).toBe('string');
    expect(v.body.details).toEqual({ errors: ['name should not be empty', 'x bad'] });
  });

  it('errores 4xx de body-parser (JSON roto, 413) conservan su status', () => {
    const e = Object.assign(new Error('Unexpected token en {"secreto"'), { status: 400, expose: true });
    const r = run(e);
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toContain('secreto');
    expect(run(Object.assign(new Error('too large'), { statusCode: 413 })).status).toBe(413);
  });

  it('N-B: un 400 sin code propio (parser de JSON envuelto por Nest) devuelve mensaje fijo, sin eco', () => {
    for (const message of [
      'Unterminated string in JSON at position 44 (line 1 column 45)',
      `Unexpected token 'h', "{"email": h"... is not valid JSON SECRETO-visible`,
      "Failed to decode param '%E0%A4%A'",
    ]) {
      const r = run(new BadRequestException(message));
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('BAD_REQUEST');
      expect(r.body.message).toBe('Solicitud mal formada.');
      expect(JSON.stringify(r.body)).not.toMatch(/SECRETO|position|decode/);
    }
  });

  it('N-B: los 400 de la propia app (con code) conservan su mensaje', () => {
    const r = run(new BadRequestException({ code: 'INVALID_TEXT', message: 'Texto inválido propio' }));
    expect(r.body.code).toBe('INVALID_TEXT');
    expect(r.body.message).toBe('Texto inválido propio');
  });

  describe('N-C: log de 500 sin inyección de líneas', () => {
    function boom(message: string) {
      return new Error(message);
    }
    const lines = () => String(errorSpy.mock.calls[0][0]).split('\n');

    it('un mensaje con líneas "at ..." no llega al log; solo la pila real', () => {
      run(boom('fallo ana@example.com\n    at evil (user-supplied-line:1:1)\n    at otra (x:2:2)'));
      const logged = String(errorSpy.mock.calls[0][0]);
      expect(logged).not.toContain('evil');
      expect(logged).not.toContain('user-supplied-line');
      expect(logged).not.toContain('otra');
      expect(logged).not.toContain('ana@example.com');
      const frames = lines().slice(1);
      expect(frames.length).toBeGreaterThan(0);
      for (const l of frames) expect(l).toMatch(/^ {4}at /);
      expect(frames.join('\n')).toContain('all-exceptions.filter.spec');
    });

    it('con PrismaClientUnknownRequestError igual', () => {
      const e = new Prisma.PrismaClientUnknownRequestError('x\n    at evil (a:1:1)', { clientVersion: 't' });
      run(e);
      expect(String(errorSpy.mock.calls[0][0])).not.toContain('evil');
    });

    it('la primera línea del log es la cabecera; ninguna línea extra sin "    at "', () => {
      run(boom('uno\ndos\r\ntres\u2028cuatro\u0085'));
      const [head, ...rest] = lines();
      expect(head).toMatch(/^requestId=[0-9a-f-]{36} POST \/api\/v1\/pets -> 500 INTERNAL_ERROR error=Error$/);
      for (const l of rest) expect(l).toMatch(/^ {4}at /);
      expect(String(errorSpy.mock.calls[0][0])).not.toMatch(/uno|dos|tres|cuatro/);
    });

    it('un marco con caracteres de control se neutraliza', () => {
      const e = new Error('m');
      e.stack = `Error: m\n    at f (/x/a.ts:1:1)\n    at g (/x/\u001b[31mb\r.ts:2:2)`;
      run(e);
      const logged = String(errorSpy.mock.calls[0][0]);
      expect(logged.includes('\u001b') || logged.includes('\r')).toBe(false);
      expect(logged).toContain('at g (/x/?[31mb?.ts:2:2)');
    });

    it('si el mensaje no aparece en la pila no se registra ninguna línea de pila', () => {
      const e = new Error('m');
      e.stack = 'otra cabecera\n    at evil (a:1:1)';
      run(e);
      expect(String(errorSpy.mock.calls[0][0])).not.toContain('evil');
    });
  });
});
