import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { UpdatePetDto } from '../../modules/pets/dto/update-pet.dto';
import { CreatePetDto } from '../../modules/pets/dto/create-pet.dto';

describe('UpdatePetDto: "" vacía birthDate y weightKg (QA N-01)', () => {
  const to = (plain: object) => plainToInstance(UpdatePetDto, plain);

  it.each([[''], ['   ']])('%j → null y sin errores', (empty) => {
    const dto = to({ birthDate: empty, weightKg: empty });
    expect(dto.birthDate).toBeNull();
    expect(dto.weightKg).toBeNull();
    expect(validateSync(dto, { whitelist: true, forbidNonWhitelisted: true })).toEqual([]);
  });

  it('valores inválidos siguen fallando', () => {
    expect(validateSync(to({ weightKg: 'abc' })).length).toBeGreaterThan(0);
    expect(validateSync(to({ birthDate: 'x' })).length).toBeGreaterThan(0);
  });

  it('el alta no cambia: "" en birthDate sigue siendo inválido', () => {
    const dto = plainToInstance(CreatePetDto, { name: 'a', species: 'b', sex: 'MALE', birthDate: '' });
    expect(validateSync(dto).length).toBeGreaterThan(0);
  });
});
