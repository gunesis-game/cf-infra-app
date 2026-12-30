import type { UserFilesError } from '../contract/user-files-error.ts';

/**
 * For testing only.
 * Tells an app why the root cannot do what it asks, and nothing more.
 */
export class TestUserFilesError extends Error implements UserFilesError {
  readonly reason: UserFilesError['reason'];

  constructor(reason: UserFilesError['reason'], message: string) {
    super(message);
    this.name = 'UserFilesError';
    this.reason = reason;
  }
}
