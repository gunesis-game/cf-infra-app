import { randomUUID } from 'node:crypto';
import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Context } from '../contract/context.ts';
import type { FileShare } from '../contract/file-share.ts';
import type { StopContext } from '../contract/stop-context.ts';
import type { FileCopier } from './file-copier.ts';
import type { FolderPaths } from './folder-paths.ts';
import type { KnownContexts } from './known-contexts.ts';
import { LocalFileShareError } from './local-file-share-error.ts';
import type { LocalOffers } from './local-offers.ts';

/** Offers and fetches files for one app, by copying them between the folders of the apps of the local root. */
export class LocalFileShare implements FileShare {
  readonly #folders: FolderPaths;
  readonly #incomingDir: string;
  readonly #offers: LocalOffers;
  readonly #copier: FileCopier;
  readonly #contexts: KnownContexts;
  readonly #stopped: AbortSignal;
  readonly #console: Console;
  /** How to end each offer that this app made here. */
  readonly #own = new Map<string, AbortController>();
  /** The disk or the quota of the developer is full. */
  readonly #fullCodes = ['ENOSPC', 'EDQUOT'];

  /** Takes a folder on the same disk for copies that are not done, and a signal that is aborted when the app has stopped. */
  constructor(folders: FolderPaths, incomingDir: string, offers: LocalOffers, copier: FileCopier, contexts: KnownContexts, stopped: AbortSignal, console: Console) {
    this.#folders = folders;
    this.#incomingDir = incomingDir;
    this.#offers = offers;
    this.#copier = copier;
    this.#contexts = contexts;
    this.#stopped = stopped;
    this.#console = console;
  }

  async offer(context: Context | StopContext, path: string): Promise<string> {
    this.#contexts.state(context);
    if ((await this.#folders.file(path)) === undefined) throw new Error(`there is no file at "${path}"`);
    // Its offers have ended, so it cannot make another one.
    if (this.#stopped.aborted) throw new Error('the app has stopped');
    const own = new AbortController();
    const text = this.#offers.add({ path, folders: this.#folders, ended: AbortSignal.any([own.signal, this.#stopped]) });
    this.#own.set(text, own);
    return text;
  }

  async withdraw(context: Context | StopContext, offer: string): Promise<void> {
    this.#contexts.state(context);
    this.#own.get(offer)?.abort();
    this.#own.delete(offer);
  }

  async fetch(context: Context | StopContext, offer: string, path: string, maxBytes: number): Promise<void> {
    this.#contexts.state(context);
    if (typeof offer !== 'string') throw new TypeError('an offer is the text that offer() returned');
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError(`${String(maxBytes)} is not a number of bytes`);
    await this.#folders.target(path);
    const found = this.#offers.get(offer);
    if (found === undefined) throw new LocalFileShareError('gone', 'nobody offers this file now');
    const temporary = join(this.#incomingDir, randomUUID());
    try {
      await this.#copier.copy(found, temporary, maxBytes, this.#stopped);
      // Resolved again, because a link can have changed during a long copy.
      await rename(temporary, await this.#folders.target(path));
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => undefined);
      throw this.#failure(error);
    }
  }

  /** The app learns nothing about the other one; the developer sees the cause. */
  #failure(error: unknown): LocalFileShareError {
    if (error instanceof LocalFileShareError) return error;
    this.#console.error('[cf-infra-app] a file could not be fetched:', error);
    if (this.#fullCodes.includes((error as NodeJS.ErrnoException).code ?? '')) return new LocalFileShareError('full', 'there is no space for the file; make some first');
    return new LocalFileShareError('unavailable', 'the file is not available now; try again later');
  }
}
