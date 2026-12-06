import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import { parseTrustProxy } from './config/env.validation';
import { QueryTextGuard } from './common/guards/query-text.guard';
import { RejectNulCharsPipe } from './common/pipes/reject-nul-chars.pipe';

/** Configuración común de la app (la usan main.ts y las pruebas e2e). */
export function configureApp(app: INestApplication) {
  // TRUST_PROXY (saltos, 0 = desactivado): sin él req.ip es la IP del proxy y el rate limit
  // contaría a todos como uno; activado de más, X-Forwarded-For permite falsear la IP.
  const hops = parseTrustProxy(app.get(ConfigService).get('TRUST_PROXY')) ?? 0;
  app.getHttpAdapter().getInstance().set('trust proxy', hops);
  // Solo para leer la cookie del refresh (sin firmar: el valor es un secreto opaco de 256 bits).
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1');
  app.useGlobalGuards(new QueryTextGuard());
  app.useGlobalPipes(
    new RejectNulCharsPipe(),
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}
