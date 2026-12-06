import { INestApplication, NestApplicationOptions, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { parseTrustProxy } from './config/env.validation';
import { JsonBodyGuard } from './common/guards/json-body.guard';
import { QueryTextGuard } from './common/guards/query-text.guard';
import { RejectNulCharsPipe } from './common/pipes/reject-nul-chars.pipe';

/** Límite del cuerpo JSON: el mismo que ya aplicaba Nest por defecto (body-parser, 100 kB). */
export const JSON_BODY_LIMIT = '100kb';

/**
 * Opciones de creación de la app (main.ts y e2e). `bodyParser: false` quita los parsers por
 * defecto de Nest (JSON y `urlencoded`); configureApp registra solo el de JSON (M1: un formulario
 * HTML de otro sitio no puede producir un cuerpo válido).
 */
export const APP_OPTIONS: NestApplicationOptions = { bodyParser: false };

/** Configuración común de la app (la usan main.ts y las pruebas e2e, creadas con APP_OPTIONS). */
export function configureApp(app: INestApplication) {
  // TRUST_PROXY (saltos, 0 = desactivado): sin él req.ip es la IP del proxy y el rate limit
  // contaría a todos como uno; activado de más, X-Forwarded-For permite falsear la IP.
  const hops = parseTrustProxy(app.get(ConfigService).get('TRUST_PROXY')) ?? 0;
  app.getHttpAdapter().getInstance().set('trust proxy', hops);
  // Solo para leer la cookie del refresh (sin firmar: el valor es un secreto opaco de 256 bits).
  (app as NestExpressApplication).useBodyParser('json', { limit: JSON_BODY_LIMIT });
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1');
  app.useGlobalGuards(new JsonBodyGuard(), new QueryTextGuard());
  app.useGlobalPipes(
    new RejectNulCharsPipe(),
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}
