import { Prisma } from '../../../generated/prisma/client';
import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PasswordHasher } from '../../common/crypto/password-hasher';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

const BCRYPT_COST = 12;
// Hash bcrypt (coste 12) de un valor aleatorio descartado. Se compara contra él cuando el
// usuario no existe para que login tarde lo mismo exista o no el email (QA F-06).
const DUMMY_PASSWORD_HASH = '$2b$12$Jh4efdmH9MOlqmvM65SdNe4DI38l0lWSgcxUrwV9lvU1xwRoxf3ma';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly hasher: PasswordHasher,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw this.emailTaken();
    }

    const passwordHash = await this.hasher.hash(dto.password, BCRYPT_COST);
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

    // Siempre se hace una comparación bcrypt (real o ficticia) antes de decidir.
    const valid = await this.hasher.compare(
      dto.password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );
    if (!user || !valid || user.deletedAt || user.status !== 'ACTIVE') {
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
