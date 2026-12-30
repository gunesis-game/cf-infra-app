import { join } from 'node:path';
import type { ContractInterface } from './contract-interface.ts';
import type { EntryChecker } from './entry-checker.ts';
import type { ExportsReport } from './exports-report.ts';
import type { FoundClass } from './found-class.ts';
import type { FoundCopy } from './found-copy.ts';
import type { ImplementingClass } from './implementing-class.ts';
import type { InterfaceReader } from './interface-reader.ts';
import type { PackageManifest } from './package-manifest.ts';
import type { RootInterface } from './root-interface.ts';
import type { RootInterfaceReader } from './root-interface-reader.ts';
import type { TextFiles } from './text-files.ts';
import type { WiringChecker } from './wiring-checker.ts';
import type { Wiring } from './wiring.ts';

/**
 * Finds the class in a project that implements an entry interface, its own interfaces that the root
 * implements, and the exports that offer the class to the root.
 * The root provides the other interfaces of the contract, so classes that implement those are the project's own business.
 */
export class ImplementationFinder {
  readonly #files: TextFiles;
  readonly #manifest: PackageManifest;
  readonly #interfaceReader: InterfaceReader;
  readonly #entryChecker: EntryChecker;
  readonly #rootInterfaces: RootInterfaceReader;
  readonly #wiringChecker: WiringChecker;
  readonly #contractDir: string;
  readonly #sourceDir: string;
  readonly #entryInterface: string;
  readonly #channelInterfaces: string[];

  /** Takes the entry interface, which names the export, and the ones that extend it and can be implemented instead. */
  constructor(
    files: TextFiles,
    manifest: PackageManifest,
    interfaceReader: InterfaceReader,
    entryChecker: EntryChecker,
    rootInterfaces: RootInterfaceReader,
    wiringChecker: WiringChecker,
    contractDir: string,
    sourceDir: string,
    entryInterface: string,
    channelInterfaces: string[],
  ) {
    this.#files = files;
    this.#manifest = manifest;
    this.#interfaceReader = interfaceReader;
    this.#entryChecker = entryChecker;
    this.#rootInterfaces = rootInterfaces;
    this.#wiringChecker = wiringChecker;
    this.#contractDir = contractDir;
    this.#sourceDir = sourceDir;
    this.#entryInterface = entryInterface;
    this.#channelInterfaces = channelInterfaces;
  }

  find(dir: string, contract: Map<string, string>): ExportsReport {
    const all = this.#interfaceReader.read(contract);
    const interfaces = new Map([this.#entryInterface, ...this.#channelInterfaces].map((name) => [name, this.#required(name, all)]));
    const choice = [...interfaces.keys()].join(' or ');
    const contractFiles = new Map([...all].map(([name, { file }]) => [name, `${this.#contractDir}/${file}`]));
    const problems: string[] = [];
    const entries: FoundClass[] = [];
    const own: RootInterface[] = [];
    const classes: ImplementingClass[] = [];
    const copies: FoundCopy[] = [];
    let found: string | undefined;
    for (const name of this.#sourceFiles(dir)) {
      const file = `${this.#sourceDir}/${name}`;
      const path = `./${file}`;
      const report = this.#entryChecker.check(dir, file, interfaces);
      const declared = this.#rootInterfaces.read(dir, file, contractFiles);
      problems.push(...[...report.problems, ...declared.problems].map((problem) => `${path}: ${problem}`));
      entries.push(...report.classes);
      own.push(...declared.interfaces);
      classes.push(...declared.classes);
      copies.push(...declared.copies);
      if (report.classes.length === 0) continue;
      if (found !== undefined) problems.push(`both ${found} and ${path} implement ${choice}; the root needs exactly one`);
      found = path;
    }
    problems.push(...this.#wiringChecker.check(entries, classes, copies, own, contractFiles, Object.keys(this.#manifest.read(dir).dependencies ?? {})));
    if (found === undefined) {
      problems.push(`no class in ${this.#sourceDir}/ implements ${choice}`);
      return { problems, exports: {}, wiring: undefined };
    }
    const wiring = this.#wiringChecker.wire(entries[0], own, contractFiles);
    return { problems, exports: { [this.#subpath(this.#required(this.#entryInterface, all).file)]: found }, wiring };
  }

  /** Returns what the root needs to create the app. Throws if it cannot be relied on. */
  wiring(dir: string, contract: Map<string, string>): Wiring {
    const { problems, wiring } = this.find(dir, contract);
    if (problems.length > 0 || wiring === undefined) {
      const list = problems.map((problem) => `  - ${problem}`).join('\n');
      throw new Error(`cf-infra-app: the app in this package has problems:\n${list}`);
    }
    return wiring;
  }

  #required(name: string, all: Map<string, ContractInterface>): ContractInterface {
    const found = all.get(name);
    if (found === undefined) throw new Error(`cf-infra-app: its own contract has no ${name}`);
    return found;
  }

  #sourceFiles(dir: string): string[] {
    const names = this.#files.listAll(join(dir, this.#sourceDir));
    return names.filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts'));
  }

  #subpath(file: string): string {
    return `./${file.replace(/\.ts$/, '')}`;
  }
}
