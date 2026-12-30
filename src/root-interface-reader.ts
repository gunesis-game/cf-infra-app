import { join } from 'node:path';
import type { ChannelNameReader } from './channel-name-reader.ts';
import type { CopyReader } from './copy-reader.ts';
import type { HeritageReader } from './heritage-reader.ts';
import type { ImplementingClass } from './implementing-class.ts';
import type { ImportReader } from './import-reader.ts';
import type { Imported } from './imported.ts';
import type { FoundProgram } from './found-program.ts';
import type { ProgramReader } from './program-reader.ts';
import type { RootInterface } from './root-interface.ts';
import type { RootInterfaceReport } from './root-interface-report.ts';
import type { SourceMasker } from './source-masker.ts';
import type { TextFiles } from './text-files.ts';

/** Finds the interfaces in a file that the root implements, and the classes that could wrongly implement them. */
export class RootInterfaceReader {
  readonly #files: TextFiles;
  readonly #masker: SourceMasker;
  readonly #imports: ImportReader;
  readonly #heritage: HeritageReader;
  readonly #channelNames: ChannelNameReader;
  readonly #programs: ProgramReader;
  readonly #copies: CopyReader;
  readonly #channelInterface: string;
  readonly #childProcessesInterface: string;
  readonly #parents: string[];

  /** Takes the interfaces of the contract that name a channel and programs, and all interfaces that an app can extend. */
  constructor(
    files: TextFiles,
    masker: SourceMasker,
    imports: ImportReader,
    heritage: HeritageReader,
    channelNames: ChannelNameReader,
    programs: ProgramReader,
    copies: CopyReader,
    channelInterface: string,
    childProcessesInterface: string,
    parents: string[],
  ) {
    this.#files = files;
    this.#masker = masker;
    this.#imports = imports;
    this.#heritage = heritage;
    this.#channelNames = channelNames;
    this.#programs = programs;
    this.#copies = copies;
    this.#channelInterface = channelInterface;
    this.#childProcessesInterface = childProcessesInterface;
    this.#parents = parents;
  }

  /** Takes the file relative to the project, with forward slashes, and the file of every interface of the contract. */
  read(dir: string, file: string, contract: Map<string, string>): RootInterfaceReport {
    const path = join(dir, file);
    const source = this.#files.read(path);
    const code = this.#masker.maskLiterals(source);
    const imported = this.#imports.read(dir, path, source);
    const problems: string[] = [];
    const interfaces: RootInterface[] = [];
    for (const match of code.matchAll(/(?<![.\w$#])(export\s+)?interface\s+([$\p{ID_Continue}]+)/gu)) {
      const heritage = this.#heritage.read(code, match.index + match[0].length, 'extends');
      const type = heritage?.types.find(({ name }) => this.#parent(name, imported, contract) !== undefined);
      const parent = type && this.#parent(type.name, imported, contract);
      if (!heritage || !type || parent === undefined) continue;
      const name = match[2];
      if (match[1] === undefined) problems.push(`${name} extends ${parent}, so it must be exported, with "export interface"`);
      if (heritage.types.length > 1) problems.push(`${name} can only extend ${parent}`);
      if (!/^\s*\}/.test(code.slice(heritage.body))) problems.push(`${name} cannot have members of its own, because the root implements it`);
      let channel = '';
      let programs: FoundProgram[] = [];
      if (parent === this.#channelInterface) {
        channel = this.#channelNames.read(type.argument, type.argumentStart, source) ?? '';
        if (channel === '') problems.push(`${name} must name its channel with a fixed text, such as "${parent}<'notes'>"`);
      } else if (parent === this.#childProcessesInterface) {
        const report = this.#programs.read(type.argument ?? '', type.argumentStart, source);
        programs = report.programs;
        problems.push(...report.unreadable.map((text) => `${name} must name its programs with fixed texts, such as "${parent}<'package:@example/python/python.exe' | 'folder:Builds/*/engine.exe'>"${text === '' ? '' : `, and not with ${text}`}`));
      } else if (type.argument !== undefined) {
        problems.push(`${name} must extend ${parent} without anything between angle brackets`);
      }
      interfaces.push({ name, file, parent, channel, programs });
    }
    return { problems, interfaces, classes: this.#classes(code, file, imported), copies: this.#copies.read(code, file, imported) };
  }

  /** Returns which interface of the contract a type is, if an app can extend it. */
  #parent(type: string, imported: Map<string, Imported>, contract: Map<string, string>): string | undefined {
    const found = imported.get(type);
    return this.#parents.find((name) => found?.name === name && found.file === contract.get(name));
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
