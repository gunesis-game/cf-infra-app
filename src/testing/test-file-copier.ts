import type { BigIntStats } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import type { TestFolderPaths } from './test-folder-paths.ts';
import { TestUserFilesError } from './test-user-files-error.ts';

/**
 * For testing only.
 * Copies files, and makes sure that a copy is the whole file as it was at one moment.
 */
export class TestFileCopier {
  readonly #chunkBytes: number;
  readonly #settleTime: number;

  /**
   * `settleTime` is how many milliseconds ago the last write must be before a copy of an app's file starts. The system
   * counts file times in steps of up to 16 ms, so a second write in the same step could not be told from the first.
   */
  constructor(chunkBytes: number, settleTime: number) {
    this.#chunkBytes = chunkBytes;
    this.#settleTime = settleTime;
  }

  /** Copies an open file that nobody changes to a new one at `path`. After an error, a part of it may be there. */
  async copy(from: FileHandle, path: string, maxBytes: number, stopped: AbortSignal): Promise<void> {
    const { size } = await from.stat({ bigint: true });
    if (size > BigInt(maxBytes)) throw new TestUserFilesError('too-large', `the file has ${size} bytes, more than the ${maxBytes} that the app accepts`);
    await this.#transfer(from, path, size, stopped);
  }

  /** The same for a file in a folder of an app, which can change at any moment. */
  async copyFrom(folders: TestFolderPaths, source: string, path: string, stopped: AbortSignal): Promise<void> {
    const from = await open(await this.#resolve(folders, source), 'r');
    try {
      const before = await this.#settled(from);
      await this.#transfer(from, path, before.size, stopped);
      // The path is resolved again, because another file can have taken its place, or a link can lead elsewhere now.
      const [after, now] = [await from.stat({ bigint: true }), await stat(await this.#resolve(folders, source), { bigint: true })];
      if (!this.#same(before, after) || !this.#same(before, now)) throw this.#changed();
    } finally {
      await from.close();
    }
  }

  async #resolve(folders: TestFolderPaths, source: string): Promise<string> {
    const real = await folders.file(source);
    if (real === undefined) throw this.#changed();
    return real;
  }

  /** Waits once if the file was just written. One that is written to again in that time is not ready to be copied. */
  async #settled(file: FileHandle): Promise<BigIntStats> {
    const first = await file.stat({ bigint: true });
    if (!this.#recent(first)) return first;
    await wait(this.#settleTime);
    const second = await file.stat({ bigint: true });
    if (!this.#same(first, second)) throw this.#changed();
    return second;
  }

  #recent({ mtimeMs }: BigIntStats): boolean {
    return Math.abs(Date.now() - Number(mtimeMs)) < this.#settleTime;
  }

  async #transfer(from: FileHandle, path: string, size: bigint, stopped: AbortSignal): Promise<void> {
    const to = await open(path, 'wx');
    try {
      const buffer = Buffer.allocUnsafe(this.#chunkBytes);
      let total = 0n;
      for (;;) {
        this.#checkGoing(stopped);
        const { bytesRead } = await from.read(buffer, 0, buffer.length, null);
        if (bytesRead === 0) break;
        total += BigInt(bytesRead);
        // Never writes more than was accepted, also if the file keeps growing.
        if (total > size) throw this.#changed();
        await to.writeFile(buffer.subarray(0, bytesRead));
      }
      if (total !== size) throw this.#changed();
      await to.sync();
      this.#checkGoing(stopped);
    } finally {
      await to.close();
    }
  }

  #checkGoing(stopped: AbortSignal): void {
    if (stopped.aborted) throw new TestUserFilesError('unavailable', 'the app has stopped');
  }

  #same(one: BigIntStats, other: BigIntStats): boolean {
    return one.dev === other.dev && one.ino === other.ino && one.size === other.size && one.mtimeNs === other.mtimeNs;
  }

  #changed(): TestUserFilesError {
    return new TestUserFilesError('unavailable', 'the file changed during the copy; try again later');
  }
}
