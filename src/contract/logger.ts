import type { ErrorLogQueue } from './error-log-queue.ts';
import type { InfoLogQueue } from './info-log-queue.ts';
import type { WarnLogQueue } from './warn-log-queue.ts';

export interface Logger {
  readonly info: InfoLogQueue;
  readonly warn: WarnLogQueue;
  readonly error: ErrorLogQueue;
}
