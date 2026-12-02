import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { isRealBirthDate } from '../../../common/validation/is-birth-date.decorator';
import { CreatePetDto } from './create-pet.dto';
import { UpdatePetDto } from './update-pet.dto';

const base = { name: 'Rex', species: 'dog', sex: 'MALE' };
const errs = async <T extends object>(cls: new () => T, plain: object) =>
  (await validate(plainToInstance(cls, plain), { whitelist: true, forbidNonWhitelisted: true })).map(
    (e) => e.property,
  );

describe('isRealBirthDate', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  it.each(['2020-02-29', '2019-05-17', '2020-02-29T10:30:00.000Z', '1900-01-01', '2026-12-01'])(
    'acepta %s',
    (v) => expect(isRealBirthDate(v, now)).toBe(true),
  );
  it.each([
    '2020-02-30',
    '2021-02-29',
    '2020-13-01',
    '2999-01-01',
    '0001-01-01',
    '1899-12-31',
    'ayer',
    '',
    '20200101',
    '+275760-09-13T00:00:00.000Z',
    '2026-12-02',
  ])('rechaza %s', (v) => expect(isRealBirthDate(v, now)).toBe(false));
  it('rechaza no cadenas', () => {
    expect(isRealBirthDate(20200101, now)).toBe(false);
    expect(isRealBirthDate(null, now)).toBe(false);
  });
});

describe('CreatePetDto', () => {
  it('acepta el mínimo y recorta', async () => {
    const dto = plainToInstance(CreatePetDto, { ...base, name: '  Rex  ' });
    expect(dto.name).toBe('Rex');
    expect(await errs(CreatePetDto, base)).toEqual([]);
  });
  it.each([{ name: '' }, { name: '   ' }, { species: '' }, { species: ' ' }, { name: null }])(
    'rechaza %j',
    async (o) => expect(await errs(CreatePetDto, { ...base, ...o })).not.toEqual([]),
  );
  it('weightKg: 0 y 9999.99 válidos; 10000, 1e20, -1, "5", NaN no', async () => {
    for (const w of [0, 9999.99, null]) expect(await errs(CreatePetDto, { ...base, weightKg: w })).toEqual([]);
    for (const w of [10000, 1e20, -1, '5', Number.NaN, Infinity])
      expect(await errs(CreatePetDto, { ...base, weightKg: w })).toEqual(['weightKg']);
  });
  it('birthDate inválida rechazada', async () => {
    expect(await errs(CreatePetDto, { ...base, birthDate: '2020-02-30' })).toEqual(['birthDate']);
  });
});

describe('UpdatePetDto (PATCH)', () => {
  it('{} es válido y null vacía los opcionales', async () => {
    expect(await errs(UpdatePetDto, {})).toEqual([]);
    expect(
      await errs(UpdatePetDto, {
        breed: null,
        birthDate: null,
        weightKg: null,
        color: null,
        approximateAge: null,
        physicalCharacteristics: null,
        description: null,
      }),
    ).toEqual([]);
  });
  it.each([{ name: null }, { species: null }, { sex: null }, { name: '' }, { name: '  ' }])(
    'rechaza %j en campos obligatorios',
    async (o) => expect(await errs(UpdatePetDto, o)).not.toEqual([]),
  );
  it('rechaza propiedades no permitidas', async () => {
    expect(await errs(UpdatePetDto, { ownerId: 'x' })).toEqual(['ownerId']);
  });
});
