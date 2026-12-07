import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Guard global de rate limit. La librería nombra el encabezado por throttler
 * (`Retry-After-login-ip`); aquí se unifica en el estándar `Retry-After` (segundos).
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected setResponseHeader(res: Record<string, any>, name: string, value: string | number) {
    super.setResponseHeader(res, name.startsWith('Retry-After') ? 'Retry-After' : name, value);
  }
}
