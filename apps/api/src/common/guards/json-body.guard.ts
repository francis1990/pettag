import { CanActivate, ExecutionContext, Injectable, UnsupportedMediaTypeException } from '@nestjs/common';

/**
 * La API solo acepta cuerpos JSON (M1). Sin parser `urlencoded` ni `multipart` (ver app.setup.ts),
 * un formulario HTML de otro sitio no puede producir un cuerpo válido; este guard además lo
 * rechaza con 415 en vez de dejar que llegue al handler con el cuerpo vacío.
 *
 * Solo se mira si la petición trae cuerpo (Content-Length > 0 o Transfer-Encoding): un POST sin
 * cuerpo (refresh, logout) o un GET no necesitan Content-Type.
 */
@Injectable()
export class JsonBodyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { headers } = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | string[] | undefined> }>();
    if (!hasBody(headers)) return true;
    const type = String(headers['content-type'] ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (type !== 'application/json') {
      throw new UnsupportedMediaTypeException({
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type must be application/json',
      });
    }
    return true;
  }
}

function hasBody(headers: Record<string, string | string[] | undefined>): boolean {
  if (headers['transfer-encoding'] !== undefined) return true;
  const length = Number(headers['content-length']);
  return Number.isFinite(length) && length > 0;
}
