import type { UserFilesError } from '../contract/user-files-error.ts';

/** Tells an app that its user's files are not available, and nothing more. */
export class LocalUserFilesError extends Error implements UserFilesError {
  readonly reason: 'not-allowed' | 'full' | 'unavailable';

  constructor(reason: 'not-allowed' | 'full' | 'unavailable', message: string) {
    super(message);
    this.name = 'UserFilesError';
    this.reason = reason;
  }
}
