import type { FileShareError } from '../contract/file-share-error.ts';

/** Tells an app why it cannot get a file, and nothing about the app that offered it. */
export class LocalFileShareError extends Error implements FileShareError {
  readonly reason: 'gone' | 'too-large' | 'full' | 'unavailable';

  constructor(reason: 'gone' | 'too-large' | 'full' | 'unavailable', message: string) {
    super(message);
    this.name = 'FileShareError';
    this.reason = reason;
  }
}
