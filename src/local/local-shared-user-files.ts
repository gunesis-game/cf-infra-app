import { rename, writeFile } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import type { Context } from '../contract/context.ts';
import type { Identity } from '../contract/identity.ts';
import type { SharedText } from '../contract/shared-text.ts';
import type { SharedUserFile } from '../contract/shared-user-file.ts';
import type { SharedUserFiles } from '../contract/shared-user-files.ts';
import type { StopContext } from '../contract/stop-context.ts';
import type { FileFailures } from './file-failures.ts';
import type { FileRules } from './file-rules.ts';
import type { FolderCopies } from './folder-copies.ts';
import type { KnownContexts } from './known-contexts.ts';
import type { SharedStore } from './shared-store.ts';

/** The files that an app has together with the other apps of the local root on its channel. */
export class LocalSharedUserFiles implements SharedUserFiles {
  readonly #store: SharedStore;
  readonly #identity: Identity;
  readonly #copies: FolderCopies;
  readonly #rules: FileRules;
  readonly #contexts: KnownContexts;
  readonly #failures: FileFailures;

  /** Takes the user where the app runs, who saves the files. */
  constructor(store: SharedStore, identity: Identity, copies: FolderCopies, rules: FileRules, contexts: KnownContexts, failures: FileFailures) {
    this.#store = store;
    this.#identity = identity;
    this.#copies = copies;
    this.#rules = rules;
    this.#contexts = contexts;
    this.#failures = failures;
  }

  async read(context: Context | StopContext, path: string): Promise<SharedText | undefined> {
    this.#check(context, path);
    const found = await this.#using(path, async (file, revision) => ({ content: await this.#rules.content(file), revision }));
    return found && Object.freeze({ text: this.#rules.text(path, found.content), revision: found.revision });
  }

  async write(context: Context | StopContext, path: string, text: string, revision?: string): Promise<string> {
    this.#check(context, path);
    this.#rules.checkText(path, text);
    this.#rules.checkRevision(revision);
    return this.#try(() => this.#store.put(path, revision, this.#identity, (content) => writeFile(content, text, 'utf8')));
  }

  async fetch(context: Context | StopContext, path: string, target: string, maxBytes: number): Promise<string | undefined> {
    this.#check(context, path);
    this.#rules.checkMaxBytes(maxBytes);
    await this.#copies.checkTarget(target);
    return this.#using(path, async (file, revision) => {
      await this.#copies.put(file, target, maxBytes);
      return revision;
    });
  }

  async save(context: Context | StopContext, path: string, source: string, revision?: string): Promise<string> {
    this.#check(context, path);
    this.#rules.checkRevision(revision);
    await this.#copies.checkSource(source);
    return this.#try(async () => {
      // Checked again when the copy is done, but it can be a long one.
      await this.#store.check(path, revision);
      return this.#copies.take(source, (copy) => this.#store.put(path, revision, this.#identity, (content) => rename(copy, content)));
    });
  }

  async list(context: Context | StopContext): Promise<readonly SharedUserFile[]> {
    this.#contexts.state(context);
    const entries = await this.#try(() => this.#store.entries());
    return Object.freeze([...entries].map(([path, { revision, size, savedBy, savedAt }]) =>
      Object.freeze({ path, size, revision, savedBy: Object.freeze({ ...savedBy }), savedAt: new Date(savedAt) })));
  }

  async remove(context: Context | StopContext, path: string, revision: string): Promise<void> {
    this.#check(context, path);
    if (revision === undefined) throw new TypeError('remove() needs the revision of the file');
    this.#rules.checkRevision(revision);
    await this.#try(() => this.#store.remove(path, revision));
  }

  #check(context: Context | StopContext, path: string): void {
    this.#contexts.state(context);
    this.#rules.checkPath(path);
  }

  /** Opens the file for the action. Returns undefined if there is no such file. */
  #using<Result>(path: string, action: (file: FileHandle, revision: string) => Promise<Result>): Promise<Result | undefined> {
    return this.#try(async () => {
      const found = await this.#store.open(path);
      if (found === undefined) return undefined;
      try {
        return await action(found.file, found.entry.revision);
      } finally {
        await found.file.close();
      }
    });
  }

  async #try<Result>(action: () => Promise<Result>): Promise<Result> {
    try {
      return await action();
    } catch (error) {
      throw this.#failures.from(error);
    }
  }
}
