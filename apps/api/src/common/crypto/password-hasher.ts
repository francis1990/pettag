import { Injectable } from '@nestjs/common';
import { Algorithm, hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';

/**
 * Argon2id con el mínimo de OWASP: m = 19 MiB, t = 2, p = 1.
 * Latencia medida el 2026-12-06 (i7-1065G7, 8 hilos, Node 22): hash ≈ 23 ms y verify ≈ 22 ms de
 * mediana (p90 ≈ 30 ms); 50 verificaciones concurrentes ≈ 0,74 s en total con un retraso máximo del
 * bucle de eventos de 8 ms. Hay que repetir la medida en el servidor real.
 *
 * @node-rs/argon2 es nativo y asíncrono (threadpool de libuv): no bloquea el hilo principal, así
 * que no hace falta el worker thread que el lote 4 puso para bcryptjs (JS puro). bcrypt se retiró
 * del todo: el proyecto no se ha publicado y no hay cuentas heredadas que migrar.
 *
 * Contra DoS (S8): la contraseña está acotada a MAX_PASSWORD_BYTES (256 bytes UTF-8) en los DTO; el
 * coste de Argon2id apenas depende de la longitud, pero el tope limita el cuerpo y el trabajo previo.
 * La memoria simultánea está acotada por el threadpool (UV_THREADPOOL_SIZE, 4 por defecto: ≤ 76 MiB)
 * y el número de intentos por el rate limit del lote 4.
 */
export const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19_456, // KiB = 19 MiB
  timeCost: 2,
  parallelism: 1,
} as const;
const ARGON2_PARAMS_PREFIX = '$argon2id$v=19$m=19456,t=2,p=1$';

/**
 * Hash Argon2id (mismos parámetros) de un valor aleatorio descartado. Se verifica contra él cuando
 * el usuario no existe para que el login tarde lo mismo exista o no el email (QA F-06).
 */
export const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$U8DzBgOVQYcHuaZXUXYTxg$faHfx50YlZa67bvkn4R6YnTwH2gTA4xK0oF9LhBeeag';

export interface VerifyResult {
  valid: boolean;
  /** true si el hash es Argon2id con otros parámetros: conviene guardar uno nuevo (p. ej. tras I4). */
  needsRehash: boolean;
}

@Injectable()
export class PasswordHasher {
  /** Hash Argon2id de una contraseña nueva. */
  hash(password: string): Promise<string> {
    return argon2Hash(password, ARGON2_OPTIONS);
  }

  /**
   * Verifica contra un hash Argon2id. Cualquier otro formato (también un `$2b$` de bcrypt) o un
   * hash mal formado da `valid: false`, nunca una excepción, y tarda lo mismo (hash ficticio).
   */
  async verify(password: string, stored: string): Promise<VerifyResult> {
    if (!stored.startsWith('$argon2id$')) {
      // Mismo trabajo que un hash real: un formato desconocido no responde antes que los demás.
      await argon2Verify(DUMMY_PASSWORD_HASH, password).catch(() => false);
      return { valid: false, needsRehash: false };
    }
    try {
      const valid = await argon2Verify(stored, password);
      return { valid, needsRehash: valid && !stored.startsWith(ARGON2_PARAMS_PREFIX) };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }
}
