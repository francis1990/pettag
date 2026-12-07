import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PasswordHasher } from '../../common/crypto/password-hasher';
import { AllowedOriginGuard } from '../../common/guards/allowed-origin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { JWT_ALGORITHM, JWT_AUDIENCE, JWT_EXPIRES_IN, JWT_ISSUER } from './auth.constants';
import { UsersController } from './users.controller';
import { UsersMeController } from './users-me.controller';
import { UsersService } from './users.service';
import { SessionsService } from './sessions.service';
import { SessionsCleanupService } from './sessions-cleanup.service';

@Module({
  imports: [
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        // Sin fallback: la validación de entorno ya garantiza un secreto de >= 32 bytes.
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          algorithm: JWT_ALGORITHM,
          issuer: JWT_ISSUER,
          audience: JWT_AUDIENCE,
          expiresIn: JWT_EXPIRES_IN,
        },
        verifyOptions: {
          algorithms: [JWT_ALGORITHM],
          issuer: JWT_ISSUER,
          audience: JWT_AUDIENCE,
        },
      }),
    }),
  ],
  controllers: [UsersController, UsersMeController],
  providers: [
    UsersService,
    SessionsService,
    SessionsCleanupService,
    JwtAuthGuard,
    AllowedOriginGuard,
    PasswordHasher,
  ],
  exports: [UsersService, JwtAuthGuard, JwtModule],
})
export class UsersModule {}
