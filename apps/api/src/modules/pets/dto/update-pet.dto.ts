import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { IsBirthDate } from '../../../common/validation/is-birth-date.decorator';
import { EmptyToNull } from '../../../common/validation/empty-to-null.decorator';
import { Trimmed } from '../../../common/validation/trimmed.decorator';
import { MAX_WEIGHT_KG, PetSexDto } from './create-pet.dto';

/**
 * PATCH: todo es opcional (ausente = no cambia).
 * - Obligatorios (name, species, sex): `null` NO es válido (400).
 * - Opcionales: `null` o cadena vacía (también en birthDate y weightKg) vacían el campo.
 */
export class UpdatePetDto {
  @ValidateIf((_o, v) => v !== undefined)
  @Trimmed()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @ValidateIf((_o, v) => v !== undefined)
  @Trimmed()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  species?: string;

  @IsOptional()
  @Trimmed()
  @IsString()
  @MaxLength(100)
  breed?: string | null;

  @ValidateIf((_o, v) => v !== undefined)
  @IsEnum(PetSexDto)
  sex?: PetSexDto;

  @IsOptional()
  @EmptyToNull()
  @IsBirthDate()
  birthDate?: string | null;

  @IsOptional()
  @Trimmed()
  @IsString()
  @MaxLength(100)
  approximateAge?: string | null;

  @IsOptional()
  @EmptyToNull()
  @IsNumber()
  @Min(0)
  @Max(MAX_WEIGHT_KG)
  weightKg?: number | null;

  @IsOptional()
  @Trimmed()
  @IsString()
  @MaxLength(100)
  color?: string | null;

  @IsOptional()
  @Trimmed()
  @IsString()
  @MaxLength(1000)
  physicalCharacteristics?: string | null;

  @IsOptional()
  @Trimmed()
  @IsString()
  @MaxLength(2000)
  description?: string | null;
}
