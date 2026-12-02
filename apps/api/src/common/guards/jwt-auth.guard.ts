import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { AuthUser } from '../auth/auth-user';

export interface AccessTokenPayload {
  sub: string;
  iat?: number;
  exp: number;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: AuthUser;
    }>();
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) {
      throw new UnauthorizedException();
    }

    let payload: Partial<AccessTokenPayload>;
    try {
      // Algoritmo, issuer y audience se imponen desde verifyOptions del JwtModule.
      payload = await this.jwt.verifyAsync<Partial<AccessTokenPayload>>(authorization.slice(7));
    } catch {
      throw new UnauthorizedException();
    }

    // `sub` debe ser un UUID en forma de cadena; un token firmado sin `sub` o con un
    // objeto no puede alcanzar a otro usuario.
    if (typeof payload.sub !== 'string' || !isUUID(payload.sub) || typeof payload.exp !== 'number') {
      throw new UnauthorizedException();
    }

    // El usuario debe existir, estar activo y no estar borrado: la baja es inmediata.
    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, status: 'ACTIVE', deletedAt: null },
      select: { id: true, email: true, status: true, createdAt: true },
    });
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException();
    }

    request.user = { id: user.id, email: user.email, status: 'ACTIVE', createdAt: user.createdAt };
    return true;
  }
}
