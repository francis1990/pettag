import { IsEmail, IsString, MaxLength } from 'class-validator';
import { MAX_PASSWORD_BYTES, MaxBytes, PASSWORD_TOO_LONG_MESSAGE } from '../../../common/validation/max-bytes.decorator';

export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @MaxLength(72)
  @MaxBytes(MAX_PASSWORD_BYTES, { message: PASSWORD_TOO_LONG_MESSAGE })
  password: string;
}
