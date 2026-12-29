import { realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { ProgramPlace } from './program-place.ts';

/** The programs that apps named. It compares full paths, because any program can have the name of another one. */
export class ProgramList {
  readonly #places: ProgramPlace[];
  readonly #ignoreCase: boolean;

  constructor(places: ProgramPlace[], ignoreCase: boolean) {
    this.#places = places;
    this.#ignoreCase = ignoreCase;
  }

  has(program: string): boolean {
    const path = this.#real(program);
    return this.#places.some((place) => this.#isAt(path, place));
  }

  #isAt(program: string, { dir, path }: ProgramPlace): boolean {
    const below = relative(this.#real(dir), program);
    if (below === '' || isAbsolute(below)) return false;
    const found = below.split(sep);
    if (found[0] === '..') return false;
    const named = path.split('/');
    const folder = named.at(-1) === '';
    if (folder) named.pop();
    return (folder ? found.length > named.length : found.length === named.length) && named.every((part, index) => this.#matches(found[index], part));
  }

  #matches(found: string, named: string): boolean {
    const pattern = named.split('*').map((text) => RegExp.escape(text)).join('.*');
    return new RegExp(`^${pattern}$`, this.#ignoreCase ? 'isu' : 'su').test(found);
  }

  /**
   * Packages are reached through links, and Windows can have a short name for a folder. A program can be gone by the
   * time that this looks, and then its folder still says where it was.
   */
  #real(path: string): string {
    try {
      return realpathSync.native(path);
    } catch {
      const parent = dirname(path);
      return parent === path ? path : join(this.#real(parent), basename(path));
    }
  }
}
