import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { TestCheckedProject } from './test-checked-project.ts';
import type { TestFolders } from './test-folders.ts';
import { TestProgramList } from './test-program-list.ts';
import type { TestProgramWatcher } from './test-program-watcher.ts';

/**
 * For testing only.
 * Finds the programs that the projects name, and has them watched if there are any.
 */
export class TestPrograms {
  readonly #folders: TestFolders;
  readonly #watcher: TestProgramWatcher;
  readonly #ignoreCase: boolean;

  constructor(folders: TestFolders, watcher: TestProgramWatcher, ignoreCase: boolean) {
    this.#folders = folders;
    this.#watcher = watcher;
    this.#ignoreCase = ignoreCase;
  }

  async watch(projects: TestCheckedProject[]): Promise<void> {
    if (projects.every(({ wiring }) => wiring.childProcesses === undefined)) return;
    const places = projects.flatMap((project) => (project.wiring.childProcesses?.programs ?? []).map(({ from, name, path }) =>
      ({ dir: from === 'package' ? this.#package(project.dir, name) : this.#folders.path(project.name, name), path })));
    await this.#watcher.start(new TestProgramList(places, this.#ignoreCase));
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
