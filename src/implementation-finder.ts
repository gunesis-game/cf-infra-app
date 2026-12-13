import { join } from 'node:path';
import type { ContractInterface } from './contract-interface.ts';
import type { DataReader } from './data-reader.ts';
import type { EntryChecker } from './entry-checker.ts';
import type { ExportsReport } from './exports-report.ts';
import type { FoundClass } from './found-class.ts';
import type { FoundData } from './found-data.ts';
import type { ImplementingClass } from './implementing-class.ts';
import type { InterfaceReader } from './interface-reader.ts';
import type { StateStoreChecker } from './state-store-checker.ts';
import type { TextFiles } from './text-files.ts';
import type { WiringChecker } from './wiring-checker.ts';
import type { Wiring } from './wiring.ts';

/**
 * Finds the class in a project that implements the entry interface, the one that keeps the data of all apps if
 * the project has it, the interfaces that describe its own data, and the exports that offer the classes to the root.
 * The root provides the other interfaces, so classes that implement those are the project's own business.
 */
export class ImplementationFinder {
  readonly #files: TextFiles;
  readonly #interfaceReader: InterfaceReader;
  readonly #entryChecker: EntryChecker;
  readonly #dataReader: DataReader;
  readonly #wiringChecker: WiringChecker;
  readonly #storeChecker: StateStoreChecker;
  readonly #contractDir: string;
  readonly #sourceDir: string;
  readonly #entryInterface: string;
  readonly #statefulInterface: string;
  readonly #storeInterface: string;

  constructor(
    files: TextFiles,
    interfaceReader: InterfaceReader,
    entryChecker: EntryChecker,
    dataReader: DataReader,
    wiringChecker: WiringChecker,
    storeChecker: StateStoreChecker,
    contractDir: string,
    sourceDir: string,
    entryInterface: string,
    statefulInterface: string,
    storeInterface: string,
  ) {
    this.#files = files;
    this.#interfaceReader = interfaceReader;
    this.#entryChecker = entryChecker;
    this.#dataReader = dataReader;
    this.#wiringChecker = wiringChecker;
    this.#storeChecker = storeChecker;
    this.#contractDir = contractDir;
    this.#sourceDir = sourceDir;
    this.#entryInterface = entryInterface;
    this.#statefulInterface = statefulInterface;
    this.#storeInterface = storeInterface;
  }

  find(dir: string, contract: Map<string, string>): ExportsReport {
    const all = this.#interfaceReader.read(contract);
    const stateful = this.#own(all, this.#statefulInterface);
    const interfaces = new Map([this.#entryInterface, this.#storeInterface].map((name) => [name, this.#own(all, name)]));
    const contractFiles = new Map([...all].map(([name, { file }]) => [name, `${this.#contractDir}/${file}`]));
    const marker = { file: `${this.#contractDir}/${stateful.file}`, name: this.#statefulInterface };
    const problems: string[] = [];
    const entries: FoundClass[] = [];
    const data: FoundData[] = [];
    const classes: ImplementingClass[] = [];
    const exports: Record<string, string> = {};
    for (const name of this.#sourceFiles(dir)) {
      const file = `${this.#sourceDir}/${name}`;
      const path = `./${file}`;
      const report = this.#entryChecker.check(dir, file, interfaces);
      const kept = this.#dataReader.read(dir, file, marker);
      problems.push(...[...report.problems, ...kept.problems].map((problem) => `${path}: ${problem}`));
      entries.push(...report.classes);
      data.push(...kept.data);
      classes.push(...kept.classes);
    }
    for (const [name, { file }] of interfaces) {
      const [first, ...others] = new Set(entries.filter(({ implemented }) => implemented.includes(name)).map((found) => `./${found.file}`));
      problems.push(...others.map((other) => `both ${first} and ${other} implement ${name}; a package can only have one`));
      if (first !== undefined) exports[this.#subpath(file)] = first;
    }
    const apps = entries.filter(({ implemented }) => implemented.includes(this.#entryInterface));
    problems.push(...this.#wiringChecker.check(apps, data, contractFiles));
    problems.push(...this.#wiringChecker.checkClasses(classes, data, contractFiles));
    problems.push(...this.#storeChecker.check(entries, classes, contractFiles));
    if (apps.length === 0) {
      problems.push(`no class in ${this.#sourceDir}/ implements ${this.#entryInterface}`);
      return { problems, exports: {}, wiring: undefined };
    }
    const stateStore = this.#storeChecker.wire(entries, contractFiles);
    const wiring = { app: this.#wiringChecker.wire(apps[0], data, contractFiles), stateful: data, ...(stateStore && { stateStore }) };
    return { problems, exports, wiring };
  }

  /** Returns what the root needs to create the classes. Throws if it cannot be relied on. */
  wiring(dir: string, contract: Map<string, string>): Wiring {
    const { problems, wiring } = this.find(dir, contract);
    if (problems.length > 0 || wiring === undefined) {
      const list = problems.map((problem) => `  - ${problem}`).join('\n');
      throw new Error(`cf-infra-app: the app in this package has problems:\n${list}`);
    }
    return wiring;
  }

  #own(all: Map<string, ContractInterface>, name: string): ContractInterface {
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
