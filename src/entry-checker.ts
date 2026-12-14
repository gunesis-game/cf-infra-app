import { join } from 'node:path';
import type { ConstructorReader } from './constructor-reader.ts';
import type { ContractInterface } from './contract-interface.ts';
import type { EntryReport } from './entry-report.ts';
import type { FoundClass } from './found-class.ts';
import type { ImportReader } from './import-reader.ts';
import type { Imported } from './imported.ts';
import type { SourceMasker } from './source-masker.ts';
import type { TextFiles } from './text-files.ts';

/** Checks that a file with an entry class exports nothing else. */
export class EntryChecker {
  readonly #files: TextFiles;
  readonly #masker: SourceMasker;
  readonly #imports: ImportReader;
  readonly #constructors: ConstructorReader;
  readonly #contractDir: string;

  constructor(
    files: TextFiles,
    masker: SourceMasker,
    imports: ImportReader,
    constructors: ConstructorReader,
    contractDir: string,
  ) {
    this.#files = files;
    this.#masker = masker;
    this.#imports = imports;
    this.#constructors = constructors;
    this.#contractDir = contractDir;
  }

  /** Takes the file relative to the project, with forward slashes. */
  check(dir: string, file: string, interfaces: Map<string, ContractInterface>): EntryReport {
    const path = join(dir, file);
    const source = this.#files.read(path);
    const code = this.#masker.maskLiterals(source);
    const top = this.#masker.maskNested(code);
    const imported = this.#imports.read(dir, path, source);
    const problems: string[] = [];
    const classes: FoundClass[] = [];

    for (const match of top.matchAll(/(?<![.\w$])export(?![\w$])/g)) {
      const declaration = /^export\s+(?:default\s+)?class\b([^{]*)\{/.exec(top.slice(match.index));
      const heritage = declaration?.[1] ?? '';
      const implemented = this.#implemented(heritage, imported, interfaces);
      const label = source.slice(match.index).split('\n', 1)[0].trim();
      if (!declaration || implemented.length === 0) {
        problems.push(`"${label}" is not allowed; only export the class that implements ${[...interfaces.keys()].join(' or ')} from ${this.#contractDir}/`);
        continue;
      }
      // The root takes the only export, so that the class can have any name.
      if (classes.length > 0) problems.push(`"${label}" is not allowed; only export one class per file`);
      if (implemented.length > 1) problems.push(`"${label}" implements ${implemented.join(' and ')}; it can only implement one of them`);
      const open = match.index + declaration[0].length;
      const body = this.#masker.maskNested(code.slice(open, top.indexOf('}', open)));
      for (const name of implemented) {
        const missing = interfaces.get(name)?.members.filter((member) => !this.#declares(body, member)) ?? [];
        problems.push(...missing.map((member) => `"${label}" does not implement ${name}.${member}`));
      }
      const name = /^\s+(?!(?:extends|implements)\b)([$\p{ID_Continue}]+)/u.exec(heritage)?.[1] ?? '';
      if (name === '') problems.push(`"${label}" needs a name`);
      const parameters = this.#constructors.read(code.slice(open), body, imported);
      if (parameters === undefined && /\bextends\b/.test(heritage)) {
        problems.push(`"${label}" extends a class, so it needs a constructor of its own that shows what the root must pass`);
      }
      classes.push({ name, file, implemented, parameters: parameters ?? [] });
    }
    // Files that implement nothing are the project's own business; they may export anything.
    return { problems: classes.length === 0 ? [] : problems, classes };
  }

  /** Returns the contract interfaces in the part of a class declaration before its body. */
  #implemented(heritage: string, imported: Map<string, Imported>, interfaces: Map<string, ContractInterface>): string[] {
    const names = /\bimplements\s+(.+)$/s.exec(heritage)?.[1].split(',') ?? [];
    return [...new Set(names.flatMap((name) => {
      const origin = imported.get(name.trim());
      const known = origin && interfaces.get(origin.name);
      return known && origin.file === `${this.#contractDir}/${known.file}` ? [origin.name] : [];
    }))];
  }

  #declares(classBody: string, member: string): boolean {
    return new RegExp(`(?<![.\\w$#])${member}\\s*[(<=:;!]`).test(classBody);
  }
}
