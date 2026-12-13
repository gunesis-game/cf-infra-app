import { join } from 'node:path';
import type { DataReport } from './data-report.ts';
import type { FoundData } from './found-data.ts';
import type { FoundStore } from './found-store.ts';
import type { HeritageReader } from './heritage-reader.ts';
import type { ImplementingClass } from './implementing-class.ts';
import type { ImportReader } from './import-reader.ts';
import type { Imported } from './imported.ts';
import type { ItemReader } from './item-reader.ts';
import type { NeedReader } from './need-reader.ts';
import type { SourceMasker } from './source-masker.ts';
import type { TextFiles } from './text-files.ts';

/** Finds the interfaces in a file that the root implements, and the classes that could wrongly implement them. */
export class DataReader {
  readonly #files: TextFiles;
  readonly #masker: SourceMasker;
  readonly #imports: ImportReader;
  readonly #heritage: HeritageReader;
  readonly #items: ItemReader;
  readonly #needs: NeedReader;
  readonly #statefulInterface: string;
  readonly #storeInterface: string;

  constructor(
    files: TextFiles,
    masker: SourceMasker,
    imports: ImportReader,
    heritage: HeritageReader,
    items: ItemReader,
    needs: NeedReader,
    statefulInterface: string,
    storeInterface: string,
  ) {
    this.#files = files;
    this.#masker = masker;
    this.#imports = imports;
    this.#heritage = heritage;
    this.#items = items;
    this.#needs = needs;
    this.#statefulInterface = statefulInterface;
    this.#storeInterface = storeInterface;
  }

  /** Takes the file relative to the project, with forward slashes, and the file of every interface of the contract. */
  read(dir: string, file: string, contract: Map<string, string>): DataReport {
    const path = join(dir, file);
    const source = this.#files.read(path);
    const code = this.#masker.maskLiterals(source);
    const imported = this.#imports.read(dir, path, source);
    const problems: string[] = [];
    const data: FoundData[] = [];
    const stores: FoundStore[] = [];
    const parents = [this.#statefulInterface, this.#storeInterface];
    for (const match of code.matchAll(/(?<![.\w$#])(export\s+)?interface\s+([$\p{ID_Continue}]+)/gu)) {
      const heritage = this.#heritage.read(code, match.index + match[0].length, 'extends');
      const parent = heritage?.types.find((type) => parents.some((name) => this.#is(imported.get(type.name), name, contract)));
      if (!heritage || !parent) continue;
      const name = match[2];
      const isStore = this.#is(imported.get(parent.name), this.#storeInterface, contract);
      const extended = isStore ? this.#storeInterface : this.#statefulInterface;
      if (match[1] === undefined) problems.push(`${name} extends ${extended}, so it must be exported, with "export interface"`);
      if (heritage.types.length > 1) problems.push(`${name} can only extend ${extended}`);
      if (!/^\s*\}/.test(code.slice(heritage.body))) problems.push(`${name} cannot have members of its own, because the root implements it; describe ${isStore ? 'what it needs' : 'its items'} in ${extended}<{ ... }>`);
      const { argument = '', argumentStart } = parent;
      const written = source.slice(argumentStart, argumentStart + argument.length);
      if (isStore) {
        const report = this.#needs.read(argument, written, imported, contract);
        problems.push(...report.problems.map((problem) => `${name} ${problem}`));
        stores.push({ name, file, needs: report.needs });
      } else {
        const report = this.#items.read(argument, written);
        problems.push(...report.problems.map((problem) => `${name} ${problem}`));
        data.push({ name, file, fields: report.fields });
      }
    }
    return { problems, data, stores, classes: this.#classes(code, file, imported) };
  }

  #classes(code: string, file: string, imported: Map<string, Imported>): ImplementingClass[] {
    return [...code.matchAll(/(?<![.\w$#])class(?![\w$])(?:\s+(?!(?:extends|implements)\b)([$\p{ID_Continue}]+))?/gu)].flatMap((match) => {
      const types = this.#heritage.read(code, match.index + match[0].length, 'implements')?.types ?? [];
      // What is not imported can only be declared in this file.
      const implemented = types.map(({ name }) => imported.get(name) ?? { file, name });
      return implemented.length === 0 ? [] : [{ name: match[1] ?? '', file, implemented }];
    });
  }

  #is(type: Imported | undefined, name: string, contract: Map<string, string>): boolean {
    return type?.name === name && type.file === contract.get(name);
  }
}
