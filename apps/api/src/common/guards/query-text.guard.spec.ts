import { BadRequestException, ExecutionContext } from '@nestjs/common';
import { QueryTextGuard } from './query-text.guard';

const ctx = (query: unknown) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ query }) }) }) as unknown as ExecutionContext;

describe('QueryTextGuard (QA N-03)', () => {
  const guard = new QueryTextGuard();

  it('deja pasar queries limpias y vacías', () => {
    expect(guard.canActivate(ctx({}))).toBe(true);
    expect(guard.canActivate(ctx({ q: 'hola 🐶', arr: ['a', 'b'] }))).toBe(true);
    expect(guard.canActivate(ctx(undefined))).toBe(true);
  });

  it.each([
    ['NUL en valor', { x: 'a\u0000' }],
    ['NUL en clave', { 'a\u0000': '1' }],
    ['NUL en array', { x: ['ok', '\u0000'] }],
    ['control', { x: '\u0001' }],
    ['surrogate suelto', { x: '\ud800' }],
    ['anidado', { x: { y: '\u0000' } }],
  ])('rechaza %s con 400', (_n, query) => {
    expect(() => guard.canActivate(ctx(query))).toThrow(BadRequestException);
  });
});
