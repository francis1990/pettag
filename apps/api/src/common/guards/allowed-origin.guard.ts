import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { parseCorsOrigins } from '../../config/env.validation';

/**
 * CSRF en las rutas que actúan con la cookie del refresh (/auth/refresh y /auth/logout).
 * Primera barrera: la cookie es SameSite=Strict. Segunda: la petición debe traer `Origin` y estar
 * en CORS_ORIGINS. Los navegadores envían `Origin` en todo POST (también del mismo origen), así
 * que su ausencia indica un cliente que no es la SPA y se rechaza.
 */
@Injectable()
export class AllowedOriginGuard implements CanActivate {
  private readonly allowed: Set<string>;

  constructor(config: ConfigService) {
    this.allowed = new Set(parseCorsOrigins(config.get('CORS_ORIGINS')));
  }

  canActivate(context: ExecutionContext): boolean {
    const origin = context.switchToHttp().getRequest<{ headers: Record<string, unknown> }>().headers
      .origin;
    if (typeof origin !== 'string' || !this.allowed.has(origin)) {
      throw new ForbiddenException({ code: 'ORIGIN_NOT_ALLOWED', message: 'Origin not allowed' });
    }
    return true;
  }
}
