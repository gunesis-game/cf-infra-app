import { join } from 'node:path';
import type { DataReport } from './data-report.ts';
import type { DeclaredHydration } from './declared-hydration.ts';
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
  readonly #hydrationInterface: string;
  readonly #storeInterface: string;

  constructor(
    files: TextFiles,
    masker: SourceMasker,
    imports: ImportReader,
    heritage: HeritageReader,
    items: ItemReader,
    needs: NeedReader,
    statefulInterface: string,
    hydrationInterface: string,
    storeInterface: string,
  ) {
    this.#files = files;
    this.#masker = masker;
    this.#imports = imports;
    this.#heritage = heritage;
    this.#items = items;
    this.#needs = needs;
    this.#statefulInterface = statefulInterface;
    this.#hydrationInterface = hydrationInterface;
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
    const hydrations: DeclaredHydration[] = [];
    const stores: FoundStore[] = [];
    const contents = new Map([
      [this.#statefulInterface, 'describe its items'],
      [this.#hydrationInterface, 'name the data that it brings back'],
      [this.#storeInterface, 'describe what it needs'],
    ]);
    for (const match of code.matchAll(/(?<![.\w$#])(export\s+)?interface\s+([$\p{ID_Continue}]+)/gu)) {
      const heritage = this.#heritage.read(code, match.index + match[0].length, 'extends');
      const parent = heritage?.types.find((type) => this.#extended(type.name, contents, imported, contract) !== undefined);
      if (!heritage || !parent) continue;
      const name = match[2];
      const extended = this.#extended(parent.name, contents, imported, contract);
      if (match[1] === undefined) problems.push(`${name} extends ${extended}, so it must be exported, with "export interface"`);
      if (heritage.types.length > 1) problems.push(`${name} can only extend ${extended}`);
      if (!/^\s*\}/.test(code.slice(heritage.body))) problems.push(`${name} cannot have members of its own, because the root implements it; ${contents.get(extended ?? '')} in ${extended}<${extended === this.#hydrationInterface ? '...' : '{ ... }'}>`);
      const { argument = '', argumentStart } = parent;
      const written = source.slice(argumentStart, argumentStart + argument.length);
      if (extended === this.#storeInterface) {
        const report = this.#needs.read(argument, written, imported, contract);
        problems.push(...report.problems.map((problem) => `${name} ${problem}`));
        stores.push({ name, file, needs: report.needs });
      } else if (extended === this.#hydrationInterface) {
        const type = /^\s*([$\p{ID_Continue}]+)\s*$/u.exec(argument)?.[1];
        // What is not imported can only be declared in this file.
        hydrations.push({ name, file, text: written.trim(), stateful: type === undefined ? undefined : imported.get(type) ?? { file, name: type } });
      } else {
        const report = this.#items.read(argument, written);
        problems.push(...report.problems.map((problem) => `${name} ${problem}`));
        data.push({ name, file, fields: report.fields });
      }
    }
    return { problems, data, hydrations, stores, classes: this.#classes(code, file, imported) };
  }

  /** Returns which of the given interfaces of the contract a type is. */
  #extended(type: string, names: Map<string, string>, imported: Map<string, Imported>, contract: Map<string, string>): string | undefined {
    const found = imported.get(type);
    return [...names.keys()].find((name) => found?.name === name && found.file === contract.get(name));
  }

  #classes(code: string, file: string, imported: Map<string, Imported>): ImplementingClass[] {
    return [...code.matchAll(/(?<![.\w$#])class(?![\w$])(?:\s+(?!(?:extends|implements)\b)([$\p{ID_Continue}]+))?/gu)].flatMap((match) => {
      const types = this.#heritage.read(code, match.index + match[0].length, 'implements')?.types ?? [];
      // What is not imported can only be declared in this file.
      const implemented = types.map(({ name }) => imported.get(name) ?? { file, name });
      return implemented.length === 0 ? [] : [{ name: match[1] ?? '', file, implemented }];
    });
  }
}
