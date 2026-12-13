import { join, matchesGlob } from 'node:path';
import type { TextFiles } from './text-files.ts';

/** Makes sure that the published package contains the folders the root needs. */
export class PackageContents {
  readonly #files: TextFiles;
  readonly #dirs: string[];

  constructor(files: TextFiles, dirs: string[]) {
    this.#files = files;
    this.#dirs = dirs;
  }

  /**
   * Adds the folders to the "files" of a package.json. Without "files", pnpm leaves out what the
   * project's .gitignore or .npmignore names; with it, those two are ignored.
   */
  complete(current: unknown): string[] {
    const listed = Array.isArray(current) ? current.filter((item) => typeof item === 'string') : [];
    const whole = listed.map((item) => item.replace(/^\.?\//, '').replace(/(?:\/\*\*(?:\/\*)?|\/)$/, ''));
    return [...this.#dirs.filter((dir) => !whole.includes(dir)), ...listed];
  }

  /** Reports what would still leave files in those folders out. */
  check(dir: string, listed: string[]): string[] {
    const present = this.#dirs.flatMap((name) => this.#files.listAll(join(dir, name)).map((file) => `${name}/${file}`));
    const problems = present
      .filter((path) => /\/\.(?:git|npm)ignore$/.test(path))
      .map((path) => `${path} can leave files out of the published package; delete it, and use the .gitignore in the project's root`);
    // Tests are not needed, so a project may leave them out.
    const needed = present.filter((path) => !path.endsWith('.test.ts'));
    for (const item of listed.filter((entry) => entry.startsWith('!'))) {
      const lost = needed.find((path) => this.#matches(path, item.slice(1)));
      if (lost) problems.push(`"${item}" in "files" of package.json leaves ${lost} out of the published package`);
    }
    return problems;
  }

  /** Like pnpm: ignores case, a pattern without a folder matches at any depth, and a folder includes its contents. */
  #matches(path: string, pattern: string): boolean {
    const clean = pattern.toLowerCase().replace(/^\.\//, '').replace(/\/$/, '');
    const glob = clean.includes('/') ? clean.replace(/^\//, '') : `**/${clean}`;
    const parts = path.toLowerCase().split('/');
    return parts.some((_part, index) => matchesGlob(parts.slice(0, index + 1).join('/'), glob));
  }
}
