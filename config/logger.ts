export type LogCallback = (msg: Error) => void;
export type Unsubscribe = () => void;

export interface LogMessageQueue {
  enqueue(msg: Error): boolean;
  dequeue(): Error | undefined;
  onEnqueue(cb: LogCallback): Unsubscribe;
  onDequeue(cb: LogCallback): Unsubscribe;
}

export interface InfoLogQueue extends LogMessageQueue {
  readonly level: 'info';
}
export interface WarnLogQueue extends LogMessageQueue {
  readonly level: 'warn';
}
export interface ErrorLogQueue extends LogMessageQueue {
  readonly level: 'error';
}

export interface Logger {
  readonly info: InfoLogQueue;
  readonly warn: WarnLogQueue;
  readonly error: ErrorLogQueue;
}
