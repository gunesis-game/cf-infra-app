import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ContractFiles } from '../contract-files.ts';
import type { ImplementationFinder } from '../implementation-finder.ts';
import type { PackageChecker } from '../package-checker.ts';
import type { PackageManifest } from '../package-manifest.ts';
import type { TestCheckedProject } from './test-checked-project.ts';
import type { TestLoadedProject } from './test-loaded-project.ts';

/**
 * For testing only.
 * Reads a project from its working tree, with the same checks as the real root, and loads its class.
 */
export class TestProjectLoader {
  readonly #checker: PackageChecker;
  readonly #finder: ImplementationFinder;
  readonly #contractFiles: ContractFiles;
  readonly #manifest: PackageManifest;

  constructor(checker: PackageChecker, finder: ImplementationFinder, contractFiles: ContractFiles, manifest: PackageManifest) {
    this.#checker = checker;
    this.#finder = finder;
    this.#contractFiles = contractFiles;
    this.#manifest = manifest;
  }

  /** Throws an error with every problem if the project does not comply. It does not run any of its code. */
  check(folder: string): TestCheckedProject {
    const dir = resolve(folder);
    const problems = this.#checker.check(dir);
    if (problems.length > 0) throw new Error(`cf-infra-app test root: the project in ${dir} is refused:\n- ${problems.join('\n- ')}`);
    const wiring = this.#finder.wiring(dir, this.#contractFiles.load());
    const manifest = this.#manifest.read(dir);
    // check() made sure that the path is written as the URL has it.
    const path = new URL(String(this.#manifest.marker(manifest).pathUrl)).pathname;
    return { dir, name: String(manifest.name), path, wiring };
  }

  async load(project: TestCheckedProject): Promise<TestLoadedProject> {
    const { dir, wiring } = project;
    const module = await import(pathToFileURL(join(dir, wiring.app.file)).href);
    const App = module[wiring.app.name];
    if (typeof App !== 'function') throw new Error(`cf-infra-app test root: ${wiring.app.file} in ${dir} does not export the class ${wiring.app.name}`);
    return { ...project, App };
  }
}
