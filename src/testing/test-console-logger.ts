import type { Logger } from '../contract/logger.ts';
import type { TestMemoryQueue } from './test-memory-queue.ts';

/**
 * For testing only.
 * Writes every message to the console as soon as the app enqueues it, after the name of the app's package.
 */
export class TestConsoleLogger implements Logger {
  readonly info: TestMemoryQueue<'info'>;
  readonly warn: TestMemoryQueue<'warn'>;
  readonly error: TestMemoryQueue<'error'>;

  constructor(name: string, info: TestMemoryQueue<'info'>, warn: TestMemoryQueue<'warn'>, error: TestMemoryQueue<'error'>, console: Console, lengthLimit: number) {
    this.info = info;
    this.warn = warn;
    this.error = error;
    for (const queue of [info, warn, error]) {
      queue.onEnqueue((msg) => console[queue.level](`[${name}]`, String(msg?.stack ?? msg).slice(0, lengthLimit)));
    }
  }
}
