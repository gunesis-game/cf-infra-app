import type { Applied } from './applied.ts';
import type { AppliedRecord } from './applied-record.ts';
import type { ContractFiles } from './contract-files.ts';
import type { ImplementationFinder } from './implementation-finder.ts';
import type { MountChecker } from './mount-checker.ts';
import type { NpmrcSettings } from './npmrc-settings.ts';
import type { OverrideChecker } from './override-checker.ts';
import type { PackageContents } from './package-contents.ts';
import type { PackageManifest } from './package-manifest.ts';
import type { PackageRules } from './package-rules.ts';
import type { SourceChecker } from './source-checker.ts';
import type { WorkspaceSettings } from './workspace-settings.ts';

/** Configures a remote project as a plugin for the root project. */
export class PluginConfigurer {
  readonly #contractFiles: ContractFiles;
  readonly #workspace: WorkspaceSettings;
  readonly #npmrc: NpmrcSettings;
  readonly #manifest: PackageManifest;
  readonly #finder: ImplementationFinder;
  readonly #sources: SourceChecker;
  readonly #contents: PackageContents;
  readonly #record: AppliedRecord;
  readonly #rules: PackageRules;
  readonly #overrides: OverrideChecker;
  readonly #mount: MountChecker;

  constructor(
    contractFiles: ContractFiles,
    workspace: WorkspaceSettings,
    npmrc: NpmrcSettings,
    manifest: PackageManifest,
    finder: ImplementationFinder,
    sources: SourceChecker,
    contents: PackageContents,
    record: AppliedRecord,
    rules: PackageRules,
    overrides: OverrideChecker,
    mount: MountChecker,
  ) {
    this.#contractFiles = contractFiles;
    this.#workspace = workspace;
    this.#npmrc = npmrc;
    this.#manifest = manifest;
    this.#finder = finder;
    this.#sources = sources;
    this.#contents = contents;
    this.#record = record;
    this.#rules = rules;
    this.#overrides = overrides;
    this.#mount = mount;
  }

  /** The pnpm hook. */
  updateConfig(config: Record<string, unknown>): Record<string, unknown> {
    const dir = config.rootProjectManifestDir ?? config.lockfileDir ?? config.dir;
    if (typeof dir !== 'string') throw new Error('cf-infra-app: pnpm did not provide the project directory');
    const firstInstall = this.#record.read(dir) === undefined;
    this.configure(dir, typeof config.workspaceDir === 'string' ? config.workspaceDir : dir);

    const required = { ...this.#workspace.values(), ...this.#npmrc.registries() };
    // A new project's own files differ by nature. After that, nothing may.
    const overridden = firstInstall ? [] : this.#overrides.check(config, required);
    if (overridden.length > 0) {
      throw new Error(
        `cf-infra-app: this command would not use the required ${overridden.join(', ')}. ` +
        "The project's files have been corrected, so run it again. If it still fails, remove the command-line option, " +
        'environment variable or user setting that changes this; it cannot be overridden',
      );
    }
    // pnpm read the project's files before this hook ran, so this run needs the settings too.
    return { ...config, ...required };
  }

  /**
   * Applies this package to a new project, or cleans up and re-applies it to one that
   * was configured before. Throws if the project breaks the plugin rules.
   */
  configure(dir: string, workspaceDir: string = dir): void {
    const contract = this.#contractFiles.load();
    const previous = this.#record.read(dir);
    const next: Applied = {
      files: this.#contractFiles.hashes(contract),
      settings: this.#workspace.keys(),
      npmrc: this.#npmrc.keys(),
      fields: this.#manifest.fields(),
    };

    // Nothing is touched while the project holds interface changes that would be lost.
    const problems = this.#contractFiles.check(dir, previous, next);
    if (problems.length === 0) {
      this.#workspace.apply(workspaceDir, this.#dropped(previous?.settings, next.settings));
      this.#npmrc.apply(workspaceDir, this.#dropped(previous?.npmrc, next.npmrc));
      this.#manifest.apply(dir, this.#dropped(previous?.fields, next.fields));
      this.#contractFiles.apply(dir, contract, previous);
      // Written last: if anything above fails, the next run still knows what to clean up.
      this.#record.write(dir, next);
    }
    problems.push(...this.#exportImplementations(dir, contract, previous === undefined));
    problems.push(...this.#sources.check(dir));
    const files = this.#contents.complete(this.#manifest.read(dir).files);
    this.#manifest.set(dir, { files });
    problems.push(...this.#contents.check(dir, files));
    const manifest = this.#manifest.read(dir);
    problems.push(...this.#rules.check(manifest));
    const declaration = this.#manifest.marker(manifest);
    // Like the classes, the declaration comes after the first install.
    if (previous !== undefined || !this.#mount.isMissing(declaration)) problems.push(...this.#mount.check(declaration));
    if (problems.length > 0) {
      const list = problems.map((problem) => `  - ${problem}`).join('\n');
      throw new Error(`cf-infra-app: this project is not a valid plugin:\n${list}`);
    }
  }

  #exportImplementations(dir: string, contract: Map<string, string>, firstInstall: boolean): string[] {
    const { problems, exports } = this.#finder.find(dir, contract);
    if (problems.length === 0) this.#manifest.set(dir, { exports });
    // The classes cannot be written before the interfaces they implement exist.
    return firstInstall && Object.keys(exports).length === 0 ? [] : problems;
  }

  #dropped(previous: string[] | undefined, next: string[]): string[] {
    return previous?.filter((name) => !next.includes(name)) ?? [];
  }
}
