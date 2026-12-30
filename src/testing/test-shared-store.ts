import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import type { Identity } from '../contract/identity.ts';
import { TestUserFilesError } from './test-user-files-error.ts';
import type { TestSharedEntry } from './test-shared-entry.ts';
import type { TestTurns } from './test-turns.ts';

/**
 * For testing only.
 * Shared files in one folder: an index with what is known about each, and the contents of each revision in a file of
 * its own that never changes. The new index is what makes a change happen, so a change is whole or not there at all.
 */
export class TestSharedStore {
  readonly #dir: string;
  readonly #contentDir: string;
  readonly #index: string;
  readonly #turns: TestTurns;

  /** The folder does not have to exist yet. Every store of the same folder must have the same turns. */
  constructor(dir: string, turns: TestTurns) {
    this.#dir = dir;
    this.#contentDir = join(dir, 'content');
    this.#index = join(dir, 'index.json');
    this.#turns = turns;
  }

  /** What is known about each file, by its path. */
  entries(): Promise<Map<string, TestSharedEntry>> {
    return this.#turns.take(this.#dir, () => this.#read());
  }

  /** Opens a file, which stays readable when it is changed or removed. The caller closes it. Returns undefined if there is none. */
  open(path: string): Promise<{ entry: TestSharedEntry; file: FileHandle } | undefined> {
    return this.#turns.take(this.#dir, async () => {
      const entry = (await this.#read()).get(path);
      return entry && { entry, file: await open(join(this.#contentDir, entry.revision), 'r') };
    });
  }

  /** Throws an error if the file is not at this revision, or is there although none was given. */
  async check(path: string, revision: string | undefined): Promise<void> {
    this.#compare((await this.entries()).get(path), revision);
  }

  /** Lets `place` create the contents at a path, and returns the new revision. Checks the old one first. */
  put(path: string, revision: string | undefined, savedBy: Identity, place: (content: string) => Promise<void>): Promise<string> {
    return this.#turns.take(this.#dir, async () => {
      const entries = await this.#read();
      const old = entries.get(path);
      this.#compare(old, revision);
      const created = randomUUID();
      const content = join(this.#contentDir, created);
      try {
        await mkdir(this.#contentDir, { recursive: true });
        await place(content);
        const { size } = await stat(content);
        entries.set(path, { revision: created, size, savedBy: { user: savedBy.user, email: savedBy.email }, savedAt: Date.now() });
        await this.#write(entries);
      } catch (error) {
        await rm(content, { force: true }).catch(() => undefined);
        throw error;
      }
      if (old) await this.#forget(old);
      return created;
    });
  }

  remove(path: string, revision: string): Promise<void> {
    return this.#turns.take(this.#dir, async () => {
      const entries = await this.#read();
      const old = entries.get(path);
      this.#compare(old, revision);
      entries.delete(path);
      await this.#write(entries);
      if (old) await this.#forget(old);
    });
  }

  #compare(entry: TestSharedEntry | undefined, revision: string | undefined): void {
    if (entry?.revision === revision) return;
    if (entry === undefined) throw new TestUserFilesError('changed', 'somebody else removed the file');
    throw new TestUserFilesError('changed', revision === undefined ? 'there is a file already' : 'somebody else changed the file');
  }

  async #read(): Promise<Map<string, TestSharedEntry>> {
    try {
      return new Map(JSON.parse(await readFile(this.#index, 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Map();
      throw error;
    }
  }

  async #write(entries: Map<string, TestSharedEntry>): Promise<void> {
    const temporary = `${this.#index}.new`;
    await writeFile(temporary, JSON.stringify([...entries]), 'utf8');
    await rename(temporary, this.#index);
  }

  /** The change has happened already, so contents that cannot be removed only take space. */
  async #forget({ revision }: TestSharedEntry): Promise<void> {
    await rm(join(this.#contentDir, revision), { force: true }).catch(() => undefined);
  }
}
