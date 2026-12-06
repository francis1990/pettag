import helmet from 'helmet';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { APP_OPTIONS, configureApp } from './app.setup';
import { ConfigService } from '@nestjs/config';
import { parseCorsOrigins } from './config/env.validation';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, APP_OPTIONS);

  app.use(helmet());
  app.enableCors({
    origin: parseCorsOrigins(app.get(ConfigService).get('CORS_ORIGINS')),
    credentials: true,
  });
  configureApp(app);

  const swaggerConfig = new DocumentBuilder()
    .setTitle('PetTag API')
    .setDescription('API REST de identificación digital de mascotas')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
