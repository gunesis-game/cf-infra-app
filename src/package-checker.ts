import { isDeepStrictEqual } from 'node:util';
import type { AppliedRecord } from './applied-record.ts';
import type { ContractFiles } from './contract-files.ts';
import type { ContractVersion } from './contract-version.ts';
import type { ImplementationFinder } from './implementation-finder.ts';
import type { MountChecker } from './mount-checker.ts';
import type { PackageManifest } from './package-manifest.ts';
import type { PackageRules } from './package-rules.ts';
import type { SourceChecker } from './source-checker.ts';

/** Checks a published package against the contract. It only reads the package; it never changes or runs it. */
export class PackageChecker {
  readonly #contractFiles: ContractFiles;
  readonly #manifest: PackageManifest;
  readonly #finder: ImplementationFinder;
  readonly #sources: SourceChecker;
  readonly #record: AppliedRecord;
  readonly #rules: PackageRules;
  readonly #version: ContractVersion;
  readonly #mount: MountChecker;

  constructor(
    contractFiles: ContractFiles,
    manifest: PackageManifest,
    finder: ImplementationFinder,
    sources: SourceChecker,
    record: AppliedRecord,
    rules: PackageRules,
    version: ContractVersion,
    mount: MountChecker,
  ) {
    this.#contractFiles = contractFiles;
    this.#manifest = manifest;
    this.#finder = finder;
    this.#sources = sources;
    this.#record = record;
    this.#rules = rules;
    this.#version = version;
    this.#mount = mount;
  }

  /** Returns every problem; a package without problems complies. */
  check(dir: string): string[] {
    const version = this.#manifest.contractVersion();
    try {
      return this.#problems(dir, version);
    } catch (error) {
      return [(error as Error).message];
    }
  }

  #problems(dir: string, version: string): string[] {
    const manifest = this.#manifest.read(dir);
    const marker = this.#manifest.marker(manifest);
    const incompatible = this.#version.problem(version, marker.contract);
    // Against another contract, the other checks would only give misleading problems.
    if (incompatible !== undefined) return [incompatible];

    const contract = this.#contractFiles.load();
    const record = this.#record.read(dir);
    const { problems, exports } = this.#finder.find(dir, contract);
    if (record === undefined) problems.push('the record of the applied contract is missing; "files" in package.json must include config and src');
    // A compatible older version had its own text for the interfaces.
    const hashes = marker.contract === version ? this.#contractFiles.hashes(contract) : record?.files ?? {};
    problems.push(...this.#contractFiles.compare(dir, hashes));
    problems.push(...this.#sources.check(dir));
    problems.push(...this.#rules.check(manifest));
    problems.push(...this.#mount.check(marker));
    if (manifest.type !== 'module') problems.push('"type" in package.json is not "module"');
    if (!isDeepStrictEqual(manifest.exports, exports)) problems.push('"exports" in package.json does not match the classes in src/');
    return problems;
  }
}
