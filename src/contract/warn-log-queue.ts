import type { LogMessageQueue } from './log-message-queue.ts';

export interface WarnLogQueue extends LogMessageQueue {
  readonly level: 'warn';
}
