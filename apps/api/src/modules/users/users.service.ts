import { Prisma } from '../../../generated/prisma/client';
import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { DUMMY_PASSWORD_HASH, PasswordHasher } from '../../common/crypto/password-hasher';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ACCESS_TOKEN_TTL_SECONDS } from './auth.constants';
import { SessionsService } from './sessions.service';

/** Resultado interno de login/registro: el refresh va a la cookie, nunca al cuerpo. */
export interface AuthResult {
  body: {
    user: { id: string; email: string; status: string; createdAt?: Date };
    accessToken: string;
    expiresIn: number;
  };
  refreshToken: string;
  refreshExpiresAt: Date;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly hasher: PasswordHasher,
  ) {}

  async register(dto: RegisterDto, userAgent?: unknown): Promise<AuthResult> {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw this.emailTaken();
    }

    const passwordHash = await this.hasher.hash(dto.password);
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

    return this.issue(user, userAgent);
  }

  async login(dto: LoginDto, userAgent?: unknown): Promise<AuthResult> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    // Siempre se verifica un hash (real o el ficticio Argon2id) antes de decidir.
    const { valid, needsRehash } = await this.hasher.verify(
      dto.password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );
    if (!user || !valid || user.deletedAt || user.status !== 'ACTIVE') {
      throw this.invalidCredentials();
    }

    if (needsRehash) {
      // Rehash a los parámetros actuales de Argon2id (p. ej. tras subirlos) con la contraseña
      // recién verificada. Condicionado al hash leído: si otro login concurrente ya lo cambió, no
      // se pisa.
      const passwordHash = await this.hasher.hash(dto.password);
      await this.prisma.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash },
        data: { passwordHash },
      });
    }

    return this.issue({ id: user.id, email: user.email, status: user.status }, userAgent);
  }

  private async issue(
    user: AuthResult['body']['user'],
    userAgent: unknown,
  ): Promise<AuthResult> {
    const session = await this.sessions.start(user.id, userAgent);
    return {
      body: { user, accessToken: session.accessToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS },
      refreshToken: session.refreshToken,
      refreshExpiresAt: session.refreshExpiresAt,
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
}
