import { dirname, relative, resolve } from 'node:path';
import type { Imported } from './imported.ts';
import type { SourceMasker } from './source-masker.ts';

/** Finds what a file imports from other files of the project. */
export class ImportReader {
  readonly #masker: SourceMasker;

  constructor(masker: SourceMasker) {
    this.#masker = masker;
  }

  /** Maps each local name to what it was imported as. Packages and `* as` imports are left out. */
  read(dir: string, path: string, source: string): Map<string, Imported> {
    const code = this.#masker.maskLiterals(source);
    const imported = new Map<string, Imported>();
    for (const match of code.matchAll(/(?<![.\w$#])import\s+(?:type\s+(?!from\b))?(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\}\s*)?from\s*(['"])/g)) {
      const start = match.index + match[0].length;
      const specifier = source.slice(start, code.indexOf(match[3], start));
      if (!/^\.{1,2}\//.test(specifier)) continue;
      const file = relative(dir, resolve(dirname(path), specifier)).replaceAll('\\', '/');
      if (match[1] !== undefined) imported.set(match[1], { file, name: 'default' });
      for (const item of match[2]?.split(',') ?? []) {
        const [name, alias = name] = item.trim().replace(/^type\s+/, '').split(/\s+as\s+/);
        if (name !== '') imported.set(alias, { file, name });
      }
    }
    return imported;
  }
}
