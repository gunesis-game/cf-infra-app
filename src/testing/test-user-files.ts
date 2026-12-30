import { randomUUID } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Context } from '../contract/context.ts';
import type { StopContext } from '../contract/stop-context.ts';
import type { UserFile } from '../contract/user-file.ts';
import type { UserFiles } from '../contract/user-files.ts';
import type { TestFileFailures } from './test-file-failures.ts';
import type { TestFileRules } from './test-file-rules.ts';
import type { TestFolderCopies } from './test-folder-copies.ts';
import type { TestKnownContexts } from './test-known-contexts.ts';
import type { TestTurns } from './test-turns.ts';

/**
 * For testing only.
 * The files of one interface of an app, for the user of the test root, in a folder of their own. Each part of a path
 * gets a prefix, so that none is a name that the system reserves, such as "con" on Windows, and a file can have the
 * name of a folder.
 */
export class TestUserFiles implements UserFiles {
  readonly #dir: string;
  readonly #copies: TestFolderCopies;
  readonly #rules: TestFileRules;
  readonly #contexts: TestKnownContexts;
  readonly #failures: TestFileFailures;
  /** Windows cannot replace a file that is open, so a file is not read and replaced at the same time. */
  readonly #turns: TestTurns;
  readonly #filePrefix = 'file-';
  readonly #folderPrefix = 'folder-';
  readonly #temporary = '.writing-';

  /** The folder does not have to exist yet. */
  constructor(dir: string, copies: TestFolderCopies, rules: TestFileRules, contexts: TestKnownContexts, failures: TestFileFailures, turns: TestTurns) {
    this.#dir = dir;
    this.#copies = copies;
    this.#rules = rules;
    this.#contexts = contexts;
    this.#failures = failures;
    this.#turns = turns;
  }

  async read(context: Context | StopContext, path: string): Promise<string | undefined> {
    this.#check(context, path);
    const content = await this.#using(path, (file) => this.#rules.content(file));
    return content && this.#rules.text(path, content);
  }

  async write(context: Context | StopContext, path: string, text: string): Promise<void> {
    this.#check(context, path);
    this.#rules.checkText(path, text);
    const temporary = join(this.#dir, `${this.#temporary}${randomUUID()}`);
    try {
      await mkdir(this.#dir, { recursive: true });
      await writeFile(temporary, text, 'utf8');
      await this.#place(temporary, path);
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => undefined);
      throw this.#failures.from(error);
    }
  }

  async fetch(context: Context | StopContext, path: string, target: string, maxBytes: number): Promise<boolean> {
    this.#check(context, path);
    this.#rules.checkMaxBytes(maxBytes);
    await this.#copies.checkTarget(target);
    return (await this.#using(path, async (file) => {
      await this.#copies.put(file, target, maxBytes);
      return true;
    })) ?? false;
  }

  async save(context: Context | StopContext, path: string, source: string): Promise<void> {
    this.#check(context, path);
    await this.#copies.checkSource(source);
    try {
      await this.#copies.take(source, (copy) => this.#place(copy, path));
    } catch (error) {
      throw this.#failures.from(error);
    }
  }

  async list(context: Context | StopContext): Promise<readonly UserFile[]> {
    this.#contexts.state(context);
    try {
      return Object.freeze(await this.#below(this.#dir, ''));
    } catch (error) {
      throw this.#failures.from(error);
    }
  }

  async remove(context: Context | StopContext, path: string): Promise<void> {
    this.#check(context, path);
    const full = this.#full(path);
    try {
      await this.#turns.take(full, () => rm(full, { force: true }));
    } catch (error) {
      throw this.#failures.from(error);
    }
  }

  #check(context: Context | StopContext, path: string): void {
    this.#contexts.state(context);
    this.#rules.checkPath(path);
  }

  /** Opens the file for the action. Returns undefined if there is no such file. */
  async #using<Result>(path: string, action: (file: FileHandle) => Promise<Result>): Promise<Result | undefined> {
    const full = this.#full(path);
    try {
      return await this.#turns.take(full, async () => {
        const file = await this.#present(open(full, 'r'));
        if (file === undefined) return undefined;
        try {
          return await action(file);
        } finally {
          await file.close();
        }
      });
    } catch (error) {
      throw this.#failures.from(error);
    }
  }

  /** Moves a complete file over the old one, so that a write is whole or not there at all. */
  async #place(temporary: string, path: string): Promise<void> {
    const full = this.#full(path);
    await mkdir(dirname(full), { recursive: true });
    await this.#turns.take(full, () => rename(temporary, full));
  }

  /** The files in a folder and the ones below it, with the start of their paths. */
  async #below(dir: string, start: string): Promise<UserFile[]> {
    const entries: Dirent[] = (await this.#present(readdir(dir, { withFileTypes: true }))) ?? [];
    const found: UserFile[] = [];
    for (const entry of entries) {
      const prefix = entry.isDirectory() ? this.#folderPrefix : this.#filePrefix;
      const part = entry.name.slice(prefix.length);
      if (!entry.name.startsWith(prefix) || !this.#rules.isPart(part)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        found.push(...await this.#below(full, `${start}${part}/`));
      } else {
        // It can have been removed since.
        const stats = await this.#present(stat(full));
        if (stats) found.push(Object.freeze({ path: `${start}${part}`, size: stats.size }));
      }
    }
    return found;
  }

  #full(path: string): string {
    const parts = path.split('/');
    const name = parts.pop();
    return join(this.#dir, ...parts.map((part) => `${this.#folderPrefix}${part}`), `${this.#filePrefix}${name}`);
  }

  async #present<Result>(found: Promise<Result>): Promise<Result | undefined> {
    try {
      return await found;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }
}
