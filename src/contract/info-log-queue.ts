import type { LogMessageQueue } from './log-message-queue.ts';

export interface InfoLogQueue extends LogMessageQueue {
  readonly level: 'info';
}
