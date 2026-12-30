import { TestUserFilesError } from './test-user-files-error.ts';

/**
 * For testing only.
 * Turns what went wrong with a file into what the app gets to know.
 */
export class TestFileFailures {
  readonly #console: Console;
  /** The disk or the quota of the developer is full, the only limit that the test root has. */
  readonly #fullCodes = ['ENOSPC', 'EDQUOT'];

  constructor(console: Console) {
    this.#console = console;
  }

  /** The app learns nothing more than what it can do; the developer sees the cause. */
  from(error: unknown): TestUserFilesError {
    if (error instanceof TestUserFilesError) return error;
    if (this.#fullCodes.includes((error as NodeJS.ErrnoException).code ?? '')) {
      this.#console.error('[cf-infra-app test root] there is no space for a file:', error);
      return new TestUserFilesError('full', 'there is no space for the file; remove some first');
    }
    this.#console.error('[cf-infra-app test root] the files are not available:', error);
    return new TestUserFilesError('unavailable', 'the files are not available now; try again later');
  }
}
