import { lstat, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/**
 * For testing only.
 * Resolves the paths that an app gives, and refuses the ones outside its folders, also through a link.
 */
export class TestFolderPaths {
  readonly #folders: string[];
  readonly #missingCodes = ['ENOENT', 'ENOTDIR'];

  /** Takes the full paths of the app's folders. */
  constructor(folders: string[]) {
    this.#folders = folders;
  }

  /** Returns the real path of a file, or undefined if nothing is there. */
  async file(path: string): Promise<string | undefined> {
    this.#check(path);
    const real = await this.#present(realpath(resolve(path)));
    if (real === undefined) return undefined;
    await this.#checkInside(real, path);
    if (!(await stat(real)).isFile()) throw new TypeError(`"${path}" is not a file`);
    return real;
  }

  /** Returns the real path for a file to create or replace. */
  async target(path: string): Promise<string> {
    this.#check(path);
    const full = resolve(path);
    const parent = await this.#present(realpath(dirname(full)));
    if (parent === undefined) throw new Error(`the folder of "${path}" does not exist`);
    const target = join(parent, basename(full));
    await this.#checkInside(target, path);
    const there = await this.#present(lstat(target));
    if (there !== undefined && !there.isFile()) throw new TypeError(`"${path}" is there already, and is not a file`);
    return target;
  }

  #check(path: string): void {
    if (typeof path !== 'string' || !isAbsolute(path)) throw new TypeError(`"${String(path)}" is not a full path`);
  }

  async #checkInside(real: string, path: string): Promise<void> {
    for (const folder of this.#folders) {
      const below = relative(await realpath(folder), real);
      if (below !== '' && below !== '..' && !below.startsWith(`..${sep}`) && !isAbsolute(below)) return;
    }
    throw new TypeError(`"${path}" is not in a folder of the app`);
  }

  /** Returns undefined if the path does not exist. */
  async #present<Result>(found: Promise<Result>): Promise<Result | undefined> {
    try {
      return await found;
    } catch (error) {
      if (this.#missingCodes.includes((error as NodeJS.ErrnoException).code ?? '')) return undefined;
      throw error;
    }
  }
}
