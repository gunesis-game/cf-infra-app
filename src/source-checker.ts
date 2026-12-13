import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import type { SourceMasker } from './source-masker.ts';
import type { TextFiles } from './text-files.ts';

/**
 * Finds Cloudflare code, and code that Node.js cannot run. It reads the project's own files, not its dependencies.
 * Which module formats are accepted is up to the root.
 */
export class SourceChecker {
  readonly #files: TextFiles;
  readonly #masker: SourceMasker;
  readonly #sourceDir: string;

  constructor(files: TextFiles, masker: SourceMasker, sourceDir: string) {
    this.#files = files;
    this.#masker = masker;
    this.#sourceDir = sourceDir;
  }

  check(dir: string): string[] {
    const names = this.#files.listAll(join(dir, this.#sourceDir));
    return names
      .filter((name) => /\.[cm]?[jt]sx?$/.test(name) && !/\.(?:test|d)\.ts$/.test(name))
      .flatMap((name) => this.#checkFile(join(dir, this.#sourceDir, name)).map((problem) => `./${this.#sourceDir}/${name}: ${problem}`));
  }

  #checkFile(path: string): string[] {
    if (/x$/.test(path)) return ['JSX is not supported'];
    const source = this.#files.read(path);
    if (!/\.[cm]?ts$/.test(path)) return this.#checkImports(source);
    try {
      // Imports that are only types are gone afterwards, as they are when the root runs the code.
      return this.#checkImports(stripTypeScriptTypes(source));
    } catch (error) {
      return [`Node.js cannot strip the types: ${(error as Error).message}`];
    }
  }

  #checkImports(source: string): string[] {
    const code = this.#masker.maskLiterals(source);
    const problems: string[] = [];
    for (const match of code.matchAll(/(?<![.\w$#])(?:from\s*|import\s*\(?\s*|require\s*\(\s*)(['"`])/g)) {
      const start = match.index + match[0].length;
      const end = code.indexOf(match[1], start);
      const specifier = source.slice(start, end);
      if (specifier.startsWith('cloudflare:')) problems.push(`imports "${specifier}"; only the root may contain Cloudflare code`);
    }
    return problems;
  }
}
