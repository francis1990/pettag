import { ArgumentMetadata, BadRequestException, Injectable, ParseUUIDPipe } from '@nestjs/common';

/**
 * Valida un UUID y lo devuelve en minúsculas (QA N-04). Las columnas de id son `text` y
 * PostgreSQL compara sensible a mayúsculas, así que un UUID válido en mayúsculas daba 404.
 * Se normaliza en lugar de rechazar: el UUID es insensible a mayúsculas por RFC 9562.
 */
@Injectable()
export class LowercaseUuidPipe extends ParseUUIDPipe {
  constructor() {
    super({
      exceptionFactory: () =>
        new BadRequestException({ code: 'INVALID_UUID', message: 'El identificador no es un UUID válido.' }),
    });
  }

  override transform(value: string, metadata: ArgumentMetadata): Promise<string> {
    return super.transform(typeof value === 'string' ? value.toLowerCase() : value, metadata);
  }
}
