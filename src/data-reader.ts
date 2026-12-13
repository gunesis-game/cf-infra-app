import { join } from 'node:path';
import type { DataReport } from './data-report.ts';
import type { FoundData } from './found-data.ts';
import type { HeritageReader } from './heritage-reader.ts';
import type { ImplementingClass } from './implementing-class.ts';
import type { ImportReader } from './import-reader.ts';
import type { Imported } from './imported.ts';
import type { ItemReader } from './item-reader.ts';
import type { SourceMasker } from './source-masker.ts';
import type { TextFiles } from './text-files.ts';

/** Finds the interfaces in a file that describe data, and the classes that could wrongly implement them. */
export class DataReader {
  readonly #files: TextFiles;
  readonly #masker: SourceMasker;
  readonly #imports: ImportReader;
  readonly #heritage: HeritageReader;
  readonly #items: ItemReader;

  constructor(files: TextFiles, masker: SourceMasker, imports: ImportReader, heritage: HeritageReader, items: ItemReader) {
    this.#files = files;
    this.#masker = masker;
    this.#imports = imports;
    this.#heritage = heritage;
    this.#items = items;
  }

  /** Takes the file relative to the project, with forward slashes, and the interface that marks data. */
  read(dir: string, file: string, stateful: Imported): DataReport {
    const path = join(dir, file);
    const source = this.#files.read(path);
    const code = this.#masker.maskLiterals(source);
    const imported = this.#imports.read(dir, path, source);
    const problems: string[] = [];
    const data: FoundData[] = [];
    for (const match of code.matchAll(/(?<![.\w$#])(export\s+)?interface\s+([$\p{ID_Continue}]+)/gu)) {
      const heritage = this.#heritage.read(code, match.index + match[0].length, 'extends');
      const parent = heritage?.types.find((type) => this.#is(imported.get(type.name), stateful));
      if (!heritage || !parent) continue;
      const name = match[2];
      if (match[1] === undefined) problems.push(`${name} extends ${stateful.name}, so it must be exported, with "export interface"`);
      if (heritage.types.length > 1) problems.push(`${name} can only extend ${stateful.name}`);
      if (!/^\s*\}/.test(code.slice(heritage.body))) problems.push(`${name} cannot have members of its own, because the root implements it; describe its items in ${stateful.name}<{ ... }>`);
      const { argument = '', argumentStart } = parent;
      const item = this.#items.read(argument, source.slice(argumentStart, argumentStart + argument.length));
      problems.push(...item.problems.map((problem) => `${name} ${problem}`));
      data.push({ name, file, fields: item.fields });
    }
    return { problems, data, classes: this.#classes(code, file, imported) };
  }

  #classes(code: string, file: string, imported: Map<string, Imported>): ImplementingClass[] {
    return [...code.matchAll(/(?<![.\w$#])class(?![\w$])(?:\s+(?!(?:extends|implements)\b)([$\p{ID_Continue}]+))?/gu)].flatMap((match) => {
      const types = this.#heritage.read(code, match.index + match[0].length, 'implements')?.types ?? [];
      // What is not imported can only be declared in this file.
      const implemented = types.map(({ name }) => imported.get(name) ?? { file, name });
      return implemented.length === 0 ? [] : [{ name: match[1] ?? '', file, implemented }];
    });
  }

  #is(type: Imported | undefined, other: Imported): boolean {
    return type?.file === other.file && type.name === other.name;
  }
}
