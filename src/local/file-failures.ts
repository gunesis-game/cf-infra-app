import { LocalUserFilesError } from './local-user-files-error.ts';

/** Turns what went wrong with a file into what the app gets to know. */
export class FileFailures {
  readonly #console: Console;
  /** The disk or the quota of the developer is full, the only limit that the local root has. */
  readonly #fullCodes = ['ENOSPC', 'EDQUOT'];

  constructor(console: Console) {
    this.#console = console;
  }

  /** The app learns nothing more than what it can do; the developer sees the cause. */
  from(error: unknown): LocalUserFilesError {
    if (error instanceof LocalUserFilesError) return error;
    if (this.#fullCodes.includes((error as NodeJS.ErrnoException).code ?? '')) {
      this.#console.error('[cf-infra-app] there is no space for a file:', error);
      return new LocalUserFilesError('full', 'there is no space for the file; remove some first');
    }
    this.#console.error('[cf-infra-app] the files are not available:', error);
    return new LocalUserFilesError('unavailable', 'the files are not available now; try again later');
  }
}
