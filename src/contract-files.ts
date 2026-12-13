import { join } from 'node:path';
import type { Applied } from './applied.ts';
import type { TextFiles } from './text-files.ts';

/** Keeps a project's copies of the interfaces equal to the ones in this package. */
export class ContractFiles {
  readonly #files: TextFiles;
  readonly #sourceDir: string;
  readonly #targetDir: string;
  readonly #header: string;

  constructor(files: TextFiles, sourceDir: string, targetDir: string, header: string) {
    this.#files = files;
    this.#sourceDir = sourceDir;
    this.#targetDir = targetDir;
    this.#header = header;
  }

  /** Returns the text to write for each interface file. */
  load(): Map<string, string> {
    const names = this.#files.list(this.#sourceDir).filter((name) => name.endsWith('.ts'));
    return new Map(names.map((name) => [name, `${this.#header}\n${this.#files.read(join(this.#sourceDir, name))}`]));
  }

  hashes(contract: Map<string, string>): Record<string, string> {
    return Object.fromEntries([...contract].map(([name, text]) => [name, this.#files.hash(text)]));
  }

  /** Reports interfaces that were changed or removed in the project. */
  check(dir: string, previous: Applied | undefined, next: Applied): string[] {
    const names = [...new Set([...Object.keys(previous?.files ?? {}), ...Object.keys(next.files)])];
    const present = names.filter((name) => this.#files.exists(join(dir, this.#targetDir, name)));
    const problems = present
      .filter((name) => {
        const hash = this.#files.hash(this.#files.read(join(dir, this.#targetDir, name)));
        return hash !== previous?.files[name] && hash !== next.files[name];
      })
      .map((name) => `${this.#targetDir}/${name} was changed; it must match the interface provided by cf-infra-app`);
    // Reconfiguring writes every file again, so absence only counts against an unchanged contract.
    const unchanged = previous !== undefined && JSON.stringify(previous.files) === JSON.stringify(next.files);
    if (unchanged && present.length > 0) {
      const missing = names.filter((name) => !present.includes(name));
      problems.push(...missing.map((name) => `${this.#targetDir}/${name} is missing`));
    }
    if (problems.length > 0) {
      const paths = present.map((name) => `${this.#targetDir}/${name}`).join(', ');
      problems.push(`to restore the interfaces, delete ${paths} and install again`);
    }
    return problems;
  }

  /** Reports interfaces in a published package that do not have the given hashes. */
  compare(dir: string, hashes: Record<string, string>): string[] {
    return Object.entries(hashes).flatMap(([name, hash]) => {
      const path = join(dir, this.#targetDir, name);
      if (!this.#files.exists(path)) return [`${this.#targetDir}/${name} is missing`];
      return this.#files.hash(this.#files.read(path)) === hash ? [] : [`${this.#targetDir}/${name} was changed`];
    });
  }

  /** Deletes the interfaces that were dropped since last time and writes the current ones. */
  apply(dir: string, contract: Map<string, string>, previous: Applied | undefined): void {
    for (const name of Object.keys(previous?.files ?? {})) {
      if (!contract.has(name)) this.#files.remove(join(dir, this.#targetDir, name));
    }
    for (const [name, text] of contract) this.#files.write(join(dir, this.#targetDir, name), text);
  }
}
