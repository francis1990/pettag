import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { CreatePetDto } from './dto/create-pet.dto';
import { UpdatePetDto } from './dto/update-pet.dto';

@Injectable()
export class PetsService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(ownerId: string) {
    return this.prisma.pet.findMany({
      where: { ownerId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: { publicProfile: true, lostStatus: true },
    });
  }

  async findOne(ownerId: string, petId: string) {
    const pet = await this.prisma.pet.findFirst({
      where: { id: petId, ownerId, deletedAt: null },
      include: { publicProfile: true, privateProfile: true, lostStatus: true },
    });
    if (!pet) throw new NotFoundException('Pet not found');
    return pet;
  }

  async create(ownerId: string, dto: CreatePetDto) {
    const pet = await this.prisma.pet.create({
      data: {
        ownerId,
        name: dto.name.trim(),
        species: dto.species.trim(),
        breed: dto.breed?.trim() || null,
        sex: dto.sex,
        birthDate: dto.birthDate ? new Date(dto.birthDate) : null,
        approximateAge: dto.approximateAge?.trim() || null,
        weightKg: dto.weightKg ?? null,
        color: dto.color?.trim() || null,
        physicalCharacteristics: dto.physicalCharacteristics?.trim() || null,
        description: dto.description?.trim() || null,
      },
    });

    await this.prisma.$transaction([
      this.prisma.petPublicProfile.create({
        data: {
          petId: pet.id,
          publicName: pet.name,
          publicSpecies: pet.species,
          publicBreed: pet.breed,
        },
      }),
      this.prisma.lostStatusRecord.create({ data: { petId: pet.id } }),
    ]);

    return this.findOne(ownerId, pet.id);
  }

  async update(ownerId: string, petId: string, dto: UpdatePetDto) {
    await this.findOne(ownerId, petId);

    const pet = await this.prisma.pet.update({
      where: { id: petId },
      data: {
        name: dto.name?.trim(),
        species: dto.species?.trim(),
        breed: dto.breed?.trim(),
        sex: dto.sex,
        birthDate: dto.birthDate ? new Date(dto.birthDate) : undefined,
        approximateAge: dto.approximateAge?.trim(),
        weightKg: dto.weightKg,
        color: dto.color?.trim(),
        physicalCharacteristics: dto.physicalCharacteristics?.trim(),
        description: dto.description?.trim(),
      },
    });

    await this.prisma.petPublicProfile.updateMany({
      where: { petId },
      data: {
        ...(dto.name !== undefined ? { publicName: pet.name } : {}),
        ...(dto.species !== undefined ? { publicSpecies: pet.species } : {}),
        ...(dto.breed !== undefined ? { publicBreed: pet.breed } : {}),
      },
    });

    return this.findOne(ownerId, petId);
  }

  async remove(ownerId: string, petId: string) {
    await this.findOne(ownerId, petId);
    await this.prisma.pet.update({
      where: { id: petId },
      data: { deletedAt: new Date() },
    });
    return { deleted: true };
  }
}
