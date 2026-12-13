import { join } from 'node:path';
import type { EntryChecker } from './entry-checker.ts';
import type { ExportsReport } from './exports-report.ts';
import type { InterfaceReader } from './interface-reader.ts';
import type { TextFiles } from './text-files.ts';

/**
 * Finds the class in a project that implements the entry interface, and the exports that offer it to the root.
 * The root provides the other interfaces, so classes that implement those are the project's own business.
 */
export class ImplementationFinder {
  readonly #files: TextFiles;
  readonly #interfaceReader: InterfaceReader;
  readonly #entryChecker: EntryChecker;
  readonly #sourceDir: string;
  readonly #entryInterface: string;

  constructor(
    files: TextFiles,
    interfaceReader: InterfaceReader,
    entryChecker: EntryChecker,
    sourceDir: string,
    entryInterface: string,
  ) {
    this.#files = files;
    this.#interfaceReader = interfaceReader;
    this.#entryChecker = entryChecker;
    this.#sourceDir = sourceDir;
    this.#entryInterface = entryInterface;
  }

  find(dir: string, contract: Map<string, string>): ExportsReport {
    const entry = this.#interfaceReader.read(contract).get(this.#entryInterface);
    if (entry === undefined) throw new Error(`cf-infra-app: its own contract has no ${this.#entryInterface}`);
    const interfaces = new Map([[this.#entryInterface, entry]]);
    const problems: string[] = [];
    let found: string | undefined;
    for (const name of this.#sourceFiles(dir)) {
      const path = `./${this.#sourceDir}/${name}`;
      const report = this.#entryChecker.check(dir, join(dir, path), interfaces);
      // Files that implement nothing are the project's own business; they are not exported.
      if (report.implemented.length === 0) continue;
      problems.push(...report.problems.map((problem) => `${path}: ${problem}`));
      if (found !== undefined) problems.push(`both ${found} and ${path} implement ${this.#entryInterface}; the root needs exactly one`);
      found = path;
    }
    if (found === undefined) {
      problems.push(`no class in ${this.#sourceDir}/ implements ${this.#entryInterface}`);
      return { problems, exports: {} };
    }
    return { problems, exports: { [this.#subpath(entry.file)]: found } };
  }

  #sourceFiles(dir: string): string[] {
    const names = this.#files.listAll(join(dir, this.#sourceDir));
    return names.filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts'));
  }

  #subpath(file: string): string {
    return `./${file.replace(/\.ts$/, '')}`;
  }
}
