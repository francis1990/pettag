import { Body, Controller, Delete, Get, Param, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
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
  findAll(@Request() req: { user: { sub: string } }) {
    return this.pets.findAll(req.user.sub);
  }

  @Post()
  create(@Request() req: { user: { sub: string } }, @Body() dto: CreatePetDto) {
    return this.pets.create(req.user.sub, dto);
  }

  @Get(':petId')
  findOne(@Request() req: { user: { sub: string } }, @Param('petId') petId: string) {
    return this.pets.findOne(req.user.sub, petId);
  }

  @Patch(':petId')
  update(
    @Request() req: { user: { sub: string } },
    @Param('petId') petId: string,
    @Body() dto: UpdatePetDto,
  ) {
    return this.pets.update(req.user.sub, petId, dto);
  }

  @Delete(':petId')
  remove(@Request() req: { user: { sub: string } }, @Param('petId') petId: string) {
    return this.pets.remove(req.user.sub, petId);
  }
}
