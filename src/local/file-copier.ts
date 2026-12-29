import type { BigIntStats } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { LocalFileShareError } from './local-file-share-error.ts';
import type { LocalOffer } from './local-offer.ts';

/** Copies an offered file, and makes sure that the copy is the whole file as it was at one moment. */
export class FileCopier {
  readonly #chunkBytes: number;
  readonly #settleTime: number;

  /**
   * `settleTime` is how many milliseconds ago the last write must be before a copy starts. The system counts file times
   * in steps of up to 16 ms, so a second write in the same step could not be told from the first.
   */
  constructor(chunkBytes: number, settleTime: number) {
    this.#chunkBytes = chunkBytes;
    this.#settleTime = settleTime;
  }

  /** Creates the file at `path`. After an error, a part of it may be there. */
  async copy(offer: LocalOffer, path: string, maxBytes: number, stopped: AbortSignal): Promise<void> {
    const source = await this.#source(offer);
    const from = await open(source, 'r');
    try {
      const before = await this.#settled(from);
      if (before.size > BigInt(maxBytes)) throw new LocalFileShareError('too-large', `the file has ${before.size} bytes, more than the ${maxBytes} that the app accepts`);
      const to = await open(path, 'wx');
      try {
        await this.#transfer(from, to, before.size, offer, stopped);
        await to.sync();
      } finally {
        await to.close();
      }
      // The path is resolved again, because another file can have taken its place, or a link can lead elsewhere now.
      const [after, now] = [await from.stat({ bigint: true }), await stat(await this.#source(offer), { bigint: true })];
      if (!this.#same(before, after) || !this.#same(before, now)) throw this.#changed();
      this.#checkGoing(offer, stopped);
    } finally {
      await from.close();
    }
  }

  async #source({ path, folders }: LocalOffer): Promise<string> {
    const source = await folders.file(path);
    if (source === undefined) throw new LocalFileShareError('gone', 'the offered file is not there any more');
    return source;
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

  async #transfer(from: FileHandle, to: FileHandle, size: bigint, offer: LocalOffer, stopped: AbortSignal): Promise<void> {
    const buffer = Buffer.allocUnsafe(this.#chunkBytes);
    let total = 0n;
    for (;;) {
      this.#checkGoing(offer, stopped);
      const { bytesRead } = await from.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      total += BigInt(bytesRead);
      // Never writes more than was accepted, also if the file keeps growing.
      if (total > size) throw this.#changed();
      await to.writeFile(buffer.subarray(0, bytesRead));
    }
    if (total !== size) throw this.#changed();
  }

  #checkGoing(offer: LocalOffer, stopped: AbortSignal): void {
    if (offer.ended.aborted) throw new LocalFileShareError('gone', 'the offer ended during the copy');
    if (stopped.aborted) throw new LocalFileShareError('unavailable', 'the app that fetches the file has stopped');
  }

  #same(one: BigIntStats, other: BigIntStats): boolean {
    return one.dev === other.dev && one.ino === other.ino && one.size === other.size && one.mtimeNs === other.mtimeNs;
  }

  #changed(): LocalFileShareError {
    return new LocalFileShareError('unavailable', 'the offered file changed during the copy; try again later');
  }
}
