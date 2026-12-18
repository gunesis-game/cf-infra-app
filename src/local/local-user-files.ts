import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Context } from '../contract/context.ts';
import type { StopContext } from '../contract/stop-context.ts';
import type { UserFiles } from '../contract/user-files.ts';
import type { KnownContexts } from './known-contexts.ts';
import { LocalUserFilesError } from './local-user-files-error.ts';

/**
 * The text files of one interface of an app, for the user of the local root, in a folder of their own. Each file gets
 * a prefix, so that no name of the contract is one that the system reserves, such as "con" on Windows.
 */
export class LocalUserFiles implements UserFiles {
  readonly #dir: string;
  readonly #contexts: KnownContexts;
  readonly #console: Console;
  readonly #prefix = 'file-';
  readonly #temporary = '.writing-';
  readonly #maxLength = 32;
  readonly #maxBytes = 10_000_000;
  readonly #pattern = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+)?$/;
  /** The disk or the quota of the developer is full, the only limit that the local root has. */
  readonly #fullCodes = ['ENOSPC', 'EDQUOT'];

  /** The folder does not have to exist yet. */
  constructor(dir: string, contexts: KnownContexts, console: Console) {
    this.#dir = dir;
    this.#contexts = contexts;
    this.#console = console;
  }

  async read(context: Context | StopContext, name: string): Promise<string | undefined> {
    this.#check(context, name);
    try {
      return await readFile(this.#path(name), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw this.#unavailable(error);
    }
  }

  async write(context: Context | StopContext, name: string, text: string): Promise<void> {
    this.#check(context, name);
    if (typeof text !== 'string') throw new TypeError('the text of a file must be a string');
    if (!text.isWellFormed()) throw new TypeError(`the text of "${name}" has lone surrogates, so it is not well-formed Unicode`);
    const bytes = Buffer.byteLength(text, 'utf8');
    if (bytes > this.#maxBytes) throw new RangeError(`"${name}" would have ${bytes} bytes as UTF-8, and a file can have at most ${this.#maxBytes}`);
    // A new file that is renamed over the old one, so that a write is whole or not there at all.
    const temporary = join(this.#dir, `${this.#temporary}${randomUUID()}`);
    try {
      await mkdir(this.#dir, { recursive: true });
      await writeFile(temporary, text, 'utf8');
      await rename(temporary, this.#path(name));
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => undefined);
      if (this.#fullCodes.includes((error as NodeJS.ErrnoException).code ?? '')) throw this.#full(error);
      throw this.#unavailable(error);
    }
  }

  async list(context: Context | StopContext): Promise<readonly string[]> {
    this.#contexts.state(context);
    let entries: string[];
    try {
      entries = await readdir(this.#dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return Object.freeze([]);
      throw this.#unavailable(error);
    }
    const names = entries.filter((entry) => entry.startsWith(this.#prefix)).map((entry) => entry.slice(this.#prefix.length));
    return Object.freeze(names.filter((name) => this.#valid(name)).sort());
  }

  async remove(context: Context | StopContext, name: string): Promise<void> {
    this.#check(context, name);
    try {
      await rm(this.#path(name), { force: true });
    } catch (error) {
      throw this.#unavailable(error);
    }
  }

  #check(context: Context | StopContext, name: string): void {
    this.#contexts.state(context);
    if (typeof name !== 'string' || !this.#valid(name)) {
      throw new TypeError(`"${String(name)}" is not the name of a file: at most ${this.#maxLength} characters, lowercase words of letters and digits joined by single hyphens, and at most one extension, such as "meeting-notes.md"`);
    }
  }

  #valid(name: string): boolean {
    return name.length <= this.#maxLength && this.#pattern.test(name);
  }

  #path(name: string): string {
    return join(this.#dir, `${this.#prefix}${name}`);
  }

  #full(error: unknown): LocalUserFilesError {
    this.#console.error('[cf-infra-app] there is no space for the files of the user:', error);
    return new LocalUserFilesError('full', 'there is no space for more files of the user; remove some first');
  }

  /** The app learns nothing more than that it can try again; the developer sees the cause. */
  #unavailable(error: unknown): LocalUserFilesError {
    this.#console.error('[cf-infra-app] the files of the user are not available:', error);
    return new LocalUserFilesError('unavailable', 'the files of the user are not available now; try again later');
  }
}
