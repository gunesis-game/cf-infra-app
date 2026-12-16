import type { Logger } from '../contract/logger.ts';
import type { MemoryQueue } from './memory-queue.ts';

/** Writes every message to the console as soon as the app enqueues it, after the name of the app's package. */
export class ConsoleLogger implements Logger {
  readonly info: MemoryQueue<'info'>;
  readonly warn: MemoryQueue<'warn'>;
  readonly error: MemoryQueue<'error'>;

  constructor(name: string, info: MemoryQueue<'info'>, warn: MemoryQueue<'warn'>, error: MemoryQueue<'error'>, console: Console, lengthLimit: number) {
    this.info = info;
    this.warn = warn;
    this.error = error;
    for (const queue of [info, warn, error]) {
      queue.onEnqueue((msg) => console[queue.level](`[${name}]`, String(msg?.stack ?? msg).slice(0, lengthLimit)));
    }
  }
}
