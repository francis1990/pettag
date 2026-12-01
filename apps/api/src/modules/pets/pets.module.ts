import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { PetsController } from './pets.controller';
import { PetsService } from './pets.service';

@Module({
  imports: [UsersModule],
  controllers: [PetsController],
  providers: [PetsService],
})
export class PetsModule {}
