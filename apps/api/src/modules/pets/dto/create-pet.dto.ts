import { IsDateString, IsEnum, IsOptional, IsString, MaxLength, IsNumber, Min } from 'class-validator';

export enum PetSexDto {
  UNKNOWN = 'UNKNOWN',
  MALE = 'MALE',
  FEMALE = 'FEMALE',
}

export class CreatePetDto {
  @IsString()
  @MaxLength(100)
  name: string;

  @IsString()
  @MaxLength(100)
  species: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  breed?: string;

  @IsEnum(PetSexDto)
  sex: PetSexDto;

  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  approximateAge?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  weightKg?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  color?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  physicalCharacteristics?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;
}
