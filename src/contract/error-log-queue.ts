import type { LogMessageQueue } from './log-message-queue.ts';

export interface ErrorLogQueue extends LogMessageQueue {
  readonly level: 'error';
}
