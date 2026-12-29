import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { CheckedProject } from './checked-project.ts';
import type { LocalFolders } from './local-folders.ts';
import { ProgramList } from './program-list.ts';
import type { ProgramWatcher } from './program-watcher.ts';

/** Finds the programs that the projects name, and has them watched if there are any. */
export class LocalPrograms {
  readonly #folders: LocalFolders;
  readonly #watcher: ProgramWatcher;
  readonly #ignoreCase: boolean;

  constructor(folders: LocalFolders, watcher: ProgramWatcher, ignoreCase: boolean) {
    this.#folders = folders;
    this.#watcher = watcher;
    this.#ignoreCase = ignoreCase;
  }

  async watch(projects: CheckedProject[]): Promise<void> {
    if (projects.every(({ wiring }) => wiring.childProcesses === undefined)) return;
    const places = projects.flatMap((project) => (project.wiring.childProcesses?.programs ?? []).map(({ from, name, path }) =>
      ({ dir: from === 'package' ? this.#package(project.dir, name) : this.#folders.path(project.name, name), path })));
    await this.#watcher.start(new ProgramList(places, this.#ignoreCase));
  }

  stop(): Promise<void> {
    return this.#watcher.stop();
  }

  /** Where Node.js finds a package for the project. */
  #package(dir: string, name: string): string {
    const paths = createRequire(join(dir, 'package.json')).resolve.paths(name) ?? [];
    return paths.map((path) => join(path, name)).find((path) => existsSync(path)) ?? join(dir, 'node_modules', name);
  }
}
