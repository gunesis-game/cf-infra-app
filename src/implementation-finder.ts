import { join } from 'node:path';
import type { EntryChecker } from './entry-checker.ts';
import type { ExportsReport } from './exports-report.ts';
import type { FoundClass } from './found-class.ts';
import type { InterfaceReader } from './interface-reader.ts';
import type { TextFiles } from './text-files.ts';
import type { WiredClass } from './wired-class.ts';
import type { WiringChecker } from './wiring-checker.ts';

/**
 * Finds the class in a project that implements the entry interface, the stateful classes that it takes, and the
 * exports that offer it to the root.
 * The root provides the other interfaces, so classes that implement those are the project's own business.
 */
export class ImplementationFinder {
  readonly #files: TextFiles;
  readonly #interfaceReader: InterfaceReader;
  readonly #entryChecker: EntryChecker;
  readonly #wiringChecker: WiringChecker;
  readonly #sourceDir: string;
  readonly #entryInterface: string;
  readonly #statefulInterface: string;

  constructor(
    files: TextFiles,
    interfaceReader: InterfaceReader,
    entryChecker: EntryChecker,
    wiringChecker: WiringChecker,
    sourceDir: string,
    entryInterface: string,
    statefulInterface: string,
  ) {
    this.#files = files;
    this.#interfaceReader = interfaceReader;
    this.#entryChecker = entryChecker;
    this.#wiringChecker = wiringChecker;
    this.#sourceDir = sourceDir;
    this.#entryInterface = entryInterface;
    this.#statefulInterface = statefulInterface;
  }

  find(dir: string, contract: Map<string, string>): ExportsReport {
    const all = this.#interfaceReader.read(contract);
    const entry = all.get(this.#entryInterface);
    const stateful = all.get(this.#statefulInterface);
    if (entry === undefined || stateful === undefined) {
      throw new Error(`cf-infra-app: its own contract has no ${entry === undefined ? this.#entryInterface : this.#statefulInterface}`);
    }
    const interfaces = new Map([[this.#entryInterface, entry], [this.#statefulInterface, stateful]]);
    const problems: string[] = [];
    const classes: FoundClass[] = [];
    let found: string | undefined;
    for (const name of this.#sourceFiles(dir)) {
      const file = `${this.#sourceDir}/${name}`;
      const path = `./${file}`;
      const report = this.#entryChecker.check(dir, file, interfaces);
      problems.push(...report.problems.map((problem) => `${path}: ${problem}`));
      classes.push(...report.classes);
      if (!report.classes.some(({ implemented }) => implemented.includes(this.#entryInterface))) continue;
      if (found !== undefined) problems.push(`both ${found} and ${path} implement ${this.#entryInterface}; the root needs exactly one`);
      found = path;
    }
    problems.push(...this.#wiringChecker.check(classes, all));
    const wiring = this.#wiringChecker.wire(classes, all);
    if (found === undefined) {
      problems.push(`no class in ${this.#sourceDir}/ implements ${this.#entryInterface}`);
      return { problems, exports: {}, wiring };
    }
    return { problems, exports: { [this.#subpath(entry.file)]: found }, wiring };
  }

  /** Returns what the root has to create, in that order. Throws if it cannot be relied on. */
  wiring(dir: string, contract: Map<string, string>): WiredClass[] {
    const { problems, wiring } = this.find(dir, contract);
    if (problems.length > 0) {
      const list = problems.map((problem) => `  - ${problem}`).join('\n');
      throw new Error(`cf-infra-app: the classes of this package have problems:\n${list}`);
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
