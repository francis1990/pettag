import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { AuthUser } from '../auth/auth-user';

export interface AccessTokenPayload {
  sub: string;
  /** Id de la fila de user_sessions con la que se emitió (Auth v2). */
  sid: string;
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
    // Igual con `sid`: los tokens anteriores a Auth v2 (sin sesión) ya no valen.
    if (
      typeof payload.sub !== 'string' ||
      !isUUID(payload.sub) ||
      typeof payload.sid !== 'string' ||
      !isUUID(payload.sid) ||
      typeof payload.exp !== 'number'
    ) {
      throw new UnauthorizedException();
    }

    // Una sola consulta (D7 a): la sesión `sid` es de `sub`, no está revocada ni caducada, y el
    // usuario existe, está activo y no está borrado. Logout y baja son inmediatos.
    const session = await this.prisma.userSession.findFirst({
      where: {
        id: payload.sid,
        userId: payload.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { status: 'ACTIVE', deletedAt: null },
      },
      select: { user: { select: { id: true, email: true, status: true, createdAt: true } } },
    });
    const user = session?.user;
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException();
    }

    request.user = { id: user.id, email: user.email, status: 'ACTIVE', createdAt: user.createdAt };
    return true;
  }
}
