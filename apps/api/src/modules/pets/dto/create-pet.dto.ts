import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IsBirthDate } from '../../../common/validation/is-birth-date.decorator';
import { Trimmed } from '../../../common/validation/trimmed.decorator';

export enum PetSexDto {
  UNKNOWN = 'UNKNOWN',
  MALE = 'MALE',
  FEMALE = 'FEMALE',
}

/** weightKg es Decimal(6,2): el máximo representable es 9999.99. */
export const MAX_WEIGHT_KG = 9999.99;

export class CreatePetDto {
  @Trimmed()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @Trimmed()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  species: string;

  @IsOptional()
  @Trimmed()
  @IsString()
  @MaxLength(100)
  breed?: string | null;

  @IsEnum(PetSexDto)
  sex: PetSexDto;

  @IsOptional()
  @IsBirthDate()
  birthDate?: string | null;

  @IsOptional()
  @Trimmed()
  @IsString()
  @MaxLength(100)
  approximateAge?: string | null;

  @IsOptional()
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
