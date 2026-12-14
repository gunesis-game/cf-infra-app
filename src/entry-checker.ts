import { join } from 'node:path';
import type { ChannelNameReader } from './channel-name-reader.ts';
import type { ConstructorReader } from './constructor-reader.ts';
import type { ContractInterface } from './contract-interface.ts';
import type { EntryReport } from './entry-report.ts';
import type { FoundChannel } from './found-channel.ts';
import type { FoundClass } from './found-class.ts';
import type { HeritageReader } from './heritage-reader.ts';
import type { HeritageType } from './heritage-type.ts';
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
  readonly #heritage: HeritageReader;
  readonly #channelNames: ChannelNameReader;
  readonly #contractDir: string;
  readonly #channels: Map<string, FoundChannel['kind']>;

  /** Takes the kind of channel of each entry interface that has one. */
  constructor(
    files: TextFiles,
    masker: SourceMasker,
    imports: ImportReader,
    constructors: ConstructorReader,
    heritage: HeritageReader,
    channelNames: ChannelNameReader,
    contractDir: string,
    channels: Map<string, FoundChannel['kind']>,
  ) {
    this.#files = files;
    this.#masker = masker;
    this.#imports = imports;
    this.#constructors = constructors;
    this.#heritage = heritage;
    this.#channelNames = channelNames;
    this.#contractDir = contractDir;
    this.#channels = channels;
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
      const keyword = /^export\s+(?:default\s+)?class(?![\w$])/.exec(top.slice(match.index));
      const start = match.index + (keyword?.[0].length ?? 0);
      const heritage = keyword ? this.#heritage.read(code, start, 'implements') : undefined;
      const types = this.#implemented(heritage?.types ?? [], imported, interfaces);
      const implemented = [...types.keys()];
      const label = source.slice(match.index).split('\n', 1)[0].trim();
      if (!heritage || implemented.length === 0) {
        problems.push(`"${label}" is not allowed; only export the class that implements ${[...interfaces.keys()].join(' or ')} from ${this.#contractDir}/`);
        continue;
      }
      // The root takes the only export, so that the class can have any name.
      if (classes.length > 0) problems.push(`"${label}" is not allowed; only export one class per file`);
      if (implemented.length > 1) problems.push(`"${label}" implements ${implemented.join(' and ')}; it can only implement one of them`);
      const channel = this.#channel(types, source);
      if (channel?.name === '') {
        const example = implemented.find((name) => this.#channels.has(name));
        problems.push(`"${label}" must name its channel with a fixed text, such as "${example}<'notes'>"`);
      }
      const open = heritage.body;
      const head = code.slice(start, open - 1);
      const body = this.#masker.maskNested(code.slice(open, top.indexOf('}', open)));
      for (const name of implemented) {
        const missing = interfaces.get(name)?.members.filter((member) => !this.#declares(body, member)) ?? [];
        problems.push(...missing.map((member) => `"${label}" does not implement ${name}.${member}`));
      }
      const name = /^\s+(?!(?:extends|implements)\b)([$\p{ID_Continue}]+)/u.exec(head)?.[1] ?? '';
      if (name === '') problems.push(`"${label}" needs a name`);
      const parameters = this.#constructors.read(code.slice(open), body, source.slice(open), imported);
      if (parameters === undefined && /\bextends\b/.test(head)) {
        problems.push(`"${label}" extends a class, so it needs a constructor of its own that shows what the root must pass`);
      }
      classes.push({ name, file, implemented, channel, parameters: parameters ?? [] });
    }
    // Files that implement nothing are the project's own business; they may export anything.
    return { problems: classes.length === 0 ? [] : problems, classes };
  }

  /** Returns which of the types are entry interfaces, under the names that those have in the contract. */
  #implemented(types: HeritageType[], imported: Map<string, Imported>, interfaces: Map<string, ContractInterface>): Map<string, HeritageType> {
    return new Map(types.flatMap((type) => {
      const origin = imported.get(type.name);
      const known = origin && interfaces.get(origin.name);
      return known && origin.file === `${this.#contractDir}/${known.file}` ? [[origin.name, type] as const] : [];
    }));
  }

  #channel(types: Map<string, HeritageType>, source: string): FoundChannel | undefined {
    for (const [name, { argument, argumentStart }] of types) {
      const kind = this.#channels.get(name);
      if (kind !== undefined) return { kind, name: this.#channelNames.read(argument, argumentStart, source) ?? '' };
    }
    return undefined;
  }

  #declares(classBody: string, member: string): boolean {
    return new RegExp(`(?<![.\\w$#])${member}\\s*[(<=:;!]`).test(classBody);
  }
}
