import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../../common/auth/auth-user';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { LowercaseUuidPipe } from '../../common/pipes/lowercase-uuid.pipe';
import { CreatePetDto } from './dto/create-pet.dto';
import { UpdatePetDto } from './dto/update-pet.dto';
import { PetsService } from './pets.service';

@ApiTags('pets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('pets')
export class PetsController {
  constructor(private readonly pets: PetsService) {}

  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.pets.findAll(user.id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePetDto) {
    return this.pets.create(user.id, dto);
  }

  @Get(':petId')
  findOne(@CurrentUser() user: AuthUser, @Param('petId', new LowercaseUuidPipe()) petId: string) {
    return this.pets.findOne(user.id, petId);
  }

  @Patch(':petId')
  update(
    @CurrentUser() user: AuthUser,
    @Param('petId', new LowercaseUuidPipe()) petId: string,
    @Body() dto: UpdatePetDto,
  ) {
    return this.pets.update(user.id, petId, dto);
  }

  @Delete(':petId')
  remove(@CurrentUser() user: AuthUser, @Param('petId', new LowercaseUuidPipe()) petId: string) {
    return this.pets.remove(user.id, petId);
  }
}
