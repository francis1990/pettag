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

  it.each([
    ['surrogate alto suelto', 'a\ud800'],
    ['surrogate bajo suelto', '\udc00a'],
    ['dos altos', '\ud83d\ud83d'],
    ['control 0x01', 'a\u0001'],
    ['escape', 'a\u001b[0m'],
    ['DEL', 'a\u007f'],
    ['C1', 'a\u0085'],
    ['retorno de carro', 'a\r\n'],
    ['clave con control', { 'a\u0001': 1 }],
  ])('rechaza %s', (_n, value) => {
    expect(() => pipe.transform(value, body)).toThrow(BadRequestException);
  });

  it('acepta \n, \t, emoji (par válido), ñ y CJK', () => {
    const v = { a: 'línea\n\tdos 🐶 ñ 猫', b: ['\ud83d\udc36'] };
    expect(pipe.transform(v, body)).toBe(v);
  });

  it('N-D: más profundidad que el máximo → 400 (fail-closed), y en el límite pasa', () => {
    const nest = (n: number) => {
      let v: unknown = 'hoja';
      for (let i = 0; i < n; i++) v = { a: v };
      return v;
    };
    expect(() => pipe.transform(nest(25), body)).toThrow(/profundidad/);
    expect(() => pipe.transform(nest(10_000), body)).toThrow(/profundidad/);
    expect(() => pipe.transform([[[[[[[[[[[[[[[[[[[[[['x']]]]]]]]]]]]]]]]]]]]]], body)).toThrow(
      /profundidad/,
    );
    const ok = nest(19);
    expect(pipe.transform(ok, body)).toBe(ok);
  });
});
