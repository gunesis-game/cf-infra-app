import { randomUUID } from 'node:crypto';
import { rename, rm } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import type { TestFileCopier } from './test-file-copier.ts';
import type { TestFolderPaths } from './test-folder-paths.ts';

/**
 * For testing only.
 * Copies files to and from the folders of one app, whole or not at all.
 */
export class TestFolderCopies {
  readonly #folders: TestFolderPaths;
  readonly #incomingDir: string;
  readonly #copier: TestFileCopier;
  readonly #stopped: AbortSignal;

  /** Takes a folder on the same disk for copies that are not done, and a signal that is aborted when the app has stopped. */
  constructor(folders: TestFolderPaths, incomingDir: string, copier: TestFileCopier, stopped: AbortSignal) {
    this.#folders = folders;
    this.#incomingDir = incomingDir;
    this.#copier = copier;
    this.#stopped = stopped;
  }

  /** Throws an error if no file can be put there. */
  async checkTarget(target: string): Promise<void> {
    await this.#folders.target(target);
  }

  /** Throws an error if there is no file of the app. */
  async checkSource(source: string): Promise<void> {
    if ((await this.#folders.file(source)) === undefined) throw new Error(`there is no file at "${source}"`);
  }

  /** Copies an open file to a path in a folder of the app. */
  async put(from: FileHandle, target: string, maxBytes: number): Promise<void> {
    await this.#through(async (temporary) => {
      await this.#copier.copy(from, temporary, maxBytes, this.#stopped);
      // Resolved again, because a link can have changed during a long copy.
      await rename(temporary, await this.#folders.target(target));
    });
  }

  /** Copies a file in a folder of the app, and gives the path of the copy to `place`, which moves it to where it belongs. */
  async take<Result>(source: string, place: (copy: string) => Promise<Result>): Promise<Result> {
    return this.#through(async (temporary) => {
      await this.#copier.copyFrom(this.#folders, source, temporary, this.#stopped);
      return place(temporary);
    });
  }

  async #through<Result>(action: (temporary: string) => Promise<Result>): Promise<Result> {
    const temporary = join(this.#incomingDir, randomUUID());
    try {
      return await action(temporary);
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => undefined);
      throw error;
    }
  }
}
