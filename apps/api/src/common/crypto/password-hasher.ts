import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Algorithm, hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import { Worker } from 'node:worker_threads';

/**
 * Argon2id con el mínimo de OWASP: m = 19 MiB, t = 2, p = 1.
 * Latencia medida el 2026-12-06 (i7-1065G7, 8 hilos, Node 22): hash ≈ 23 ms y verify ≈ 22 ms de
 * mediana (p90 ≈ 30 ms); 50 verificaciones concurrentes ≈ 0,74 s en total con un retraso máximo del
 * bucle de eventos de 8 ms. Hay que repetir la medida en el servidor real.
 *
 * @node-rs/argon2 es nativo y asíncrono (threadpool de libuv): no bloquea el hilo principal, así
 * que los hashes nuevos ya no necesitan el worker del lote 4.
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

const BCRYPT_PREFIX = /^\$2[aby]\$\d{2}\$/;
/** bcrypt ignora todo lo que pase de 72 bytes de la contraseña. */
const BCRYPT_MAX_BYTES = 72;

export interface VerifyResult {
  valid: boolean;
  /**
   * true si conviene guardar un hash nuevo con esta contraseña: bcrypt heredado (solo si la
   * contraseña ocupa menos de 72 bytes, ver verify) o Argon2id con otros parámetros.
   */
  needsRehash: boolean;
}

// bcryptjs (heredado) es JS puro: ~350 ms por comparación con coste 12. Solo se usa para verificar
// hashes antiguos (rehash progresivo) y se ejecuta en un worker thread para no bloquear el bucle
// de eventos (lote 4). Cuando no queden hashes bcrypt se podrá retirar junto con bcryptjs.
const BCRYPT_WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const bcrypt = require(workerData.bcryptPath);
parentPort.on('message', async ({ id, op, password, arg }) => {
  try {
    const result = op === 'hash' ? await bcrypt.hash(password, arg) : await bcrypt.compare(password, arg);
    parentPort.postMessage({ id, result });
  } catch (error) {
    parentPort.postMessage({ id, error: 'bcrypt failed' });
  }
});
`;

interface Pending {
  resolve: (value: any) => void;
  reject: (reason: Error) => void;
}

@Injectable()
export class PasswordHasher implements OnModuleDestroy {
  private worker?: Worker;
  private nextId = 0;
  private readonly pending = new Map<number, Pending>();

  /** Hash Argon2id de una contraseña nueva. */
  hash(password: string): Promise<string> {
    return argon2Hash(password, ARGON2_OPTIONS);
  }

  /**
   * Verifica contra un hash Argon2id o bcrypt heredado. Nunca lanza por un hash mal formado:
   * devuelve `valid: false`.
   *
   * Regla S8 para bcrypt heredado: bcrypt solo usó los primeros 72 bytes UTF-8 al crear el hash, así
   * que se verifica igual que entonces (se le pasa la contraseña completa y bcrypt la trunca): las
   * cuentas creadas con más de 72 bytes vuelven a entrar con su contraseña completa, sin perder ni
   * ganar seguridad respecto a lo que ya tenían. El rehash a Argon2id solo se pide si la contraseña
   * ocupa menos de 72 bytes, porque entonces lo verificado es exactamente lo que se va a guardar. Con más
   * de 72 bytes, bcrypt no ha comprobado el resto; rehashear fijaría como contraseña la variante
   * tecleada en ese intento (un error después del byte 72 la cambiaría sin avisar), así que el hash
   * se queda en bcrypt hasta que el usuario cambie la contraseña.
   */
  async verify(password: string, stored: string): Promise<VerifyResult> {
    if (BCRYPT_PREFIX.test(stored)) {
      const valid = await this.bcrypt<boolean>('compare', password, stored);
      // Estrictamente menor (Security B3): con 72 bytes justos, la entrada puede ser el prefijo
      // truncado de una contraseña más larga y rehashearla dejaría fuera la contraseña completa.
      const fits = Buffer.byteLength(password, 'utf8') < BCRYPT_MAX_BYTES;
      return { valid, needsRehash: fits };
    }
    if (stored.startsWith('$argon2')) {
      try {
        const valid = await argon2Verify(stored, password);
        return { valid, needsRehash: !stored.startsWith(ARGON2_PARAMS_PREFIX) };
      } catch {
        return { valid: false, needsRehash: false };
      }
    }
    return { valid: false, needsRehash: false };
  }

  /** Solo para pruebas: crea un hash bcrypt como los heredados. */
  legacyBcryptHash(password: string, cost: number): Promise<string> {
    return this.bcrypt<string>('hash', password, cost);
  }

  async onModuleDestroy() {
    await this.worker?.terminate();
    this.worker = undefined;
    this.failAll(new Error('PasswordHasher cerrado'));
  }

  private bcrypt<T>(op: 'hash' | 'compare', password: string, arg: string | number): Promise<T> {
    const worker = this.ensureWorker();
    return new Promise<T>((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ id, op, password, arg });
    });
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(BCRYPT_WORKER_SOURCE, {
      eval: true,
      workerData: { bcryptPath: require.resolve('bcryptjs') },
    });
    worker.unref(); // no impide que el proceso termine
    worker.on('message', (msg: { id: number; result?: unknown; error?: string }) => {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(msg.error));
      else entry.resolve(msg.result);
    });
    worker.on('error', (error) => this.drop(worker, error));
    worker.on('exit', () => this.drop(worker, new Error('worker de bcrypt terminado')));
    this.worker = worker;
    return worker;
  }

  /** Si el worker muere, se rechazan las tareas en vuelo y se crea otro en la siguiente llamada. */
  private drop(worker: Worker, error: Error) {
    if (this.worker === worker) this.worker = undefined;
    this.failAll(error);
  }

  private failAll(error: Error) {
    for (const entry of this.pending.values()) entry.reject(error);
    this.pending.clear();
  }
}
