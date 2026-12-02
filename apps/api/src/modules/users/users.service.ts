import { Prisma } from '../../../generated/prisma/client';
import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw this.emailTaken();
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    let user;
    try {
      user = await this.prisma.user.create({
        data: {
          email,
          passwordHash,
          status: 'ACTIVE',
        },
        select: { id: true, email: true, status: true, createdAt: true },
      });
    } catch (error) {
      // Carrera de registro: otra petición creó el mismo email entre la consulta y el alta.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw this.emailTaken();
      }
      throw error;
    }

    return {
      user,
      accessToken: await this.createAccessToken(user.id),
    };
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user || user.deletedAt || user.status !== 'ACTIVE') {
      throw this.invalidCredentials();
    }

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) {
      throw this.invalidCredentials();
    }

    return {
      user: { id: user.id, email: user.email, status: user.status },
      accessToken: await this.createAccessToken(user.id),
    };
  }

  private invalidCredentials() {
    return new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' });
  }

  private emailTaken() {
    return new ConflictException({
      code: 'EMAIL_ALREADY_REGISTERED',
      message: 'Email is already registered',
    });
  }

  private createAccessToken(id: string) {
    // Solo `sub`: el email no viaja en el token.
    return this.jwt.signAsync({ sub: id });
  }
}
