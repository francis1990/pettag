import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Worker } from 'node:worker_threads';

// bcryptjs es JS puro: en el hilo principal, cada comparación (coste 12, ~350 ms) hace que
// cualquier otra petición (/health incluido) tarde decenas de vueltas de bucle a ser atendida.
// Se ejecuta en un worker thread propio; el hilo principal queda libre. Sin dependencias nuevas.
// (Auth v2 sustituye bcryptjs por Argon2id nativo; entonces este worker desaparece.)
const WORKER_SOURCE = `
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

  hash(password: string, cost: number): Promise<string> {
    return this.call('hash', password, cost);
  }

  compare(password: string, hash: string): Promise<boolean> {
    return this.call('compare', password, hash);
  }

  async onModuleDestroy() {
    await this.worker?.terminate();
    this.worker = undefined;
    this.failAll(new Error('PasswordHasher cerrado'));
  }

  private call<T>(op: 'hash' | 'compare', password: string, arg: string | number): Promise<T> {
    const worker = this.ensureWorker();
    return new Promise<T>((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ id, op, password, arg });
    });
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(WORKER_SOURCE, {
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
