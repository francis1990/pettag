import { BadRequestException } from '@nestjs/common';
import { RejectNulCharsPipe } from './reject-nul-chars.pipe';

describe('RejectNulCharsPipe', () => {
  const pipe = new RejectNulCharsPipe();
  const body = { type: 'body' } as const;

  it('deja pasar valores limpios, no cadenas y null', () => {
    const v = { a: 'hola ñ 🐶', n: 1, b: null, arr: ['x', { y: 'z' }] };
    expect(pipe.transform(v, body)).toBe(v);
    expect(pipe.transform(undefined, body)).toBeUndefined();
  });

  it.each([
    ['cadena', 'a\u0000b'],
    ['propiedad', { a: 'a\u0000' }],
    ['clave', { 'a\u0000': 1 }],
    ['anidado', { a: [{ b: { c: ['\u0000'] } }] }],
  ])('rechaza NUL en %s', (_n, value) => {
    expect(() => pipe.transform(value, body)).toThrow(BadRequestException);
  });

  it('también en parámetros y query', () => {
    expect(() => pipe.transform('\u0000', { type: 'param' })).toThrow(BadRequestException);
    expect(() => pipe.transform({ q: '\u0000' }, { type: 'query' })).toThrow(BadRequestException);
  });
});
