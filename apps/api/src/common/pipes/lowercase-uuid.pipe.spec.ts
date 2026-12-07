import { BadRequestException } from '@nestjs/common';
import { LowercaseUuidPipe } from './lowercase-uuid.pipe';

describe('LowercaseUuidPipe (QA N-04)', () => {
  const pipe = new LowercaseUuidPipe();
  const meta = { type: 'param', data: 'petId' } as const;
  const id = '3f2b8c1e-9a4d-4e6f-8b7a-0c1d2e3f4a5b';

  it('devuelve el UUID en minúsculas', async () => {
    await expect(pipe.transform(id.toUpperCase(), meta)).resolves.toBe(id);
    await expect(pipe.transform(id, meta)).resolves.toBe(id);
    await expect(pipe.transform(id.replace(/^3f2b/, '3F2b'), meta)).resolves.toBe(id);
  });

  it('sigue rechazando lo que no es UUID', async () => {
    for (const bad of ['', 'abc', `${id}x`, id.replace(/-/g, '')]) {
      await expect(pipe.transform(bad, meta)).rejects.toThrow(BadRequestException);
    }
  });
});
