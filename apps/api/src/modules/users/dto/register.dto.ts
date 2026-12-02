import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { MAX_PASSWORD_BYTES, MaxBytes, PASSWORD_TOO_LONG_MESSAGE } from '../../../common/validation/max-bytes.decorator';

export class RegisterDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @MinLength(12)
  @MaxLength(72)
  @MaxBytes(MAX_PASSWORD_BYTES, { message: PASSWORD_TOO_LONG_MESSAGE })
  @Matches(/[a-z]/, { message: 'password must contain a lowercase letter' })
  @Matches(/[A-Z]/, { message: 'password must contain an uppercase letter' })
  @Matches(/[0-9]/, { message: 'password must contain a number' })
  password: string;
}
