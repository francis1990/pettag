import { INestApplication, ValidationPipe } from '@nestjs/common';
import { RejectNulCharsPipe } from './common/pipes/reject-nul-chars.pipe';

/** Configuración común de la app (la usan main.ts y las pruebas e2e). */
export function configureApp(app: INestApplication) {
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new RejectNulCharsPipe(),
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}
