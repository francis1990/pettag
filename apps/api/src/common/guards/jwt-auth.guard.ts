import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';

export interface AccessTokenPayload {
  sub: string;
  iat?: number;
  exp: number;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: unknown;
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

    request.user = payload;
    return true;
  }
}
