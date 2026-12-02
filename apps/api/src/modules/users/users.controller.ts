import { Body, Controller, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthThrottle } from '../../common/throttling/auth-throttle.decorator';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@Controller('auth')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @AuthThrottle('register')
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.users.register(dto);
  }

  @AuthThrottle('login')
  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.users.login(dto);
  }
}
