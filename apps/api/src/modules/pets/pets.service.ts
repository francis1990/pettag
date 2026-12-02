import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { CreatePetDto } from './dto/create-pet.dto';
import { UpdatePetDto } from './dto/update-pet.dto';

const petNotFound = () =>
  new NotFoundException({ code: 'PET_NOT_FOUND', message: 'Pet not found' });

/** Texto opcional: undefined = no tocar; null o vacío = vaciar; otro = valor recortado. */
function optionalText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  return value === null || value.trim() === '' ? null : value.trim();
}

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
    if (!pet) throw petNotFound();
    return pet;
  }

  /** Mascota, perfil público y estado de pérdida en UNA transacción: todo o nada. */
  async create(ownerId: string, dto: CreatePetDto) {
    const petId = await this.prisma.$transaction(async (tx) => {
      const pet = await tx.pet.create({
        data: {
          ownerId,
          name: dto.name,
          species: dto.species,
          breed: optionalText(dto.breed) ?? null,
          sex: dto.sex,
          birthDate: dto.birthDate ? new Date(dto.birthDate) : null,
          approximateAge: optionalText(dto.approximateAge) ?? null,
          weightKg: dto.weightKg ?? null,
          color: optionalText(dto.color) ?? null,
          physicalCharacteristics: optionalText(dto.physicalCharacteristics) ?? null,
          description: optionalText(dto.description) ?? null,
        },
      });
      await tx.petPublicProfile.create({
        data: {
          petId: pet.id,
          publicName: pet.name,
          publicSpecies: pet.species,
          publicBreed: pet.breed,
        },
      });
      await tx.lostStatusRecord.create({ data: { petId: pet.id } });
      return pet.id;
    });

    return this.findOne(ownerId, petId);
  }

  async update(ownerId: string, petId: string, dto: UpdatePetDto) {
    const breed = optionalText(dto.breed);
    const data = {
      name: dto.name,
      species: dto.species,
      breed,
      sex: dto.sex,
      birthDate: dto.birthDate === undefined ? undefined : dto.birthDate && new Date(dto.birthDate),
      approximateAge: optionalText(dto.approximateAge),
      weightKg: dto.weightKg,
      color: optionalText(dto.color),
      physicalCharacteristics: optionalText(dto.physicalCharacteristics),
      description: optionalText(dto.description),
    };

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.pet.updateMany({
        where: { id: petId, ownerId, deletedAt: null },
        data,
      });
      if (count === 0) throw petNotFound();

      await tx.petPublicProfile.updateMany({
        where: { petId },
        data: {
          ...(dto.name !== undefined ? { publicName: dto.name } : {}),
          ...(dto.species !== undefined ? { publicSpecies: dto.species } : {}),
          ...(breed !== undefined ? { publicBreed: breed } : {}),
        },
      });
    });

    return this.findOne(ownerId, petId);
  }

  async remove(ownerId: string, petId: string) {
    const { count } = await this.prisma.pet.updateMany({
      where: { id: petId, ownerId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (count === 0) throw petNotFound();
    return { deleted: true };
  }
}
