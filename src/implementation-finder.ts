import { join } from 'node:path';
import type { DataReader } from './data-reader.ts';
import type { DeclaredHydration } from './declared-hydration.ts';
import type { EntryChecker } from './entry-checker.ts';
import type { ExportsReport } from './exports-report.ts';
import type { FoundClass } from './found-class.ts';
import type { FoundData } from './found-data.ts';
import type { FoundStore } from './found-store.ts';
import type { ImplementingClass } from './implementing-class.ts';
import type { InterfaceReader } from './interface-reader.ts';
import type { TextFiles } from './text-files.ts';
import type { WiringChecker } from './wiring-checker.ts';
import type { Wiring } from './wiring.ts';

/**
 * Finds the class in a project that implements the entry interface, its own interfaces that the root
 * implements, and the exports that offer the class to the root.
 * The root provides the other interfaces of the contract, so classes that implement those are the project's own business.
 */
export class ImplementationFinder {
  readonly #files: TextFiles;
  readonly #interfaceReader: InterfaceReader;
  readonly #entryChecker: EntryChecker;
  readonly #dataReader: DataReader;
  readonly #wiringChecker: WiringChecker;
  readonly #contractDir: string;
  readonly #sourceDir: string;
  readonly #entryInterface: string;

  constructor(
    files: TextFiles,
    interfaceReader: InterfaceReader,
    entryChecker: EntryChecker,
    dataReader: DataReader,
    wiringChecker: WiringChecker,
    contractDir: string,
    sourceDir: string,
    entryInterface: string,
  ) {
    this.#files = files;
    this.#interfaceReader = interfaceReader;
    this.#entryChecker = entryChecker;
    this.#dataReader = dataReader;
    this.#wiringChecker = wiringChecker;
    this.#contractDir = contractDir;
    this.#sourceDir = sourceDir;
    this.#entryInterface = entryInterface;
  }

  find(dir: string, contract: Map<string, string>): ExportsReport {
    const all = this.#interfaceReader.read(contract);
    const entry = all.get(this.#entryInterface);
    if (entry === undefined) throw new Error(`cf-infra-app: its own contract has no ${this.#entryInterface}`);
    const interfaces = new Map([[this.#entryInterface, entry]]);
    const contractFiles = new Map([...all].map(([name, { file }]) => [name, `${this.#contractDir}/${file}`]));
    const problems: string[] = [];
    const entries: FoundClass[] = [];
    const data: FoundData[] = [];
    const hydrations: DeclaredHydration[] = [];
    const stores: FoundStore[] = [];
    const classes: ImplementingClass[] = [];
    let found: string | undefined;
    for (const name of this.#sourceFiles(dir)) {
      const file = `${this.#sourceDir}/${name}`;
      const path = `./${file}`;
      const report = this.#entryChecker.check(dir, file, interfaces);
      const kept = this.#dataReader.read(dir, file, contractFiles);
      problems.push(...[...report.problems, ...kept.problems].map((problem) => `${path}: ${problem}`));
      entries.push(...report.classes);
      data.push(...kept.data);
      hydrations.push(...kept.hydrations);
      stores.push(...kept.stores);
      classes.push(...kept.classes);
      if (report.classes.length === 0) continue;
      if (found !== undefined) problems.push(`both ${found} and ${path} implement ${this.#entryInterface}; the root needs exactly one`);
      found = path;
    }
    problems.push(...this.#wiringChecker.check(entries, classes, data, hydrations, stores, contractFiles));
    if (found === undefined) {
      problems.push(`no class in ${this.#sourceDir}/ implements ${this.#entryInterface}`);
      return { problems, exports: {}, wiring: undefined };
    }
    const wiring = this.#wiringChecker.wire(entries[0], data, hydrations, stores, contractFiles);
    return { problems, exports: { [this.#subpath(entry.file)]: found }, wiring };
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

  #sourceFiles(dir: string): string[] {
    const names = this.#files.listAll(join(dir, this.#sourceDir));
    return names.filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts'));
  }

  #subpath(file: string): string {
    return `./${file.replace(/\.ts$/, '')}`;
  }
}
