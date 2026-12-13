import { join } from 'node:path';
import type { TextFiles } from './text-files.ts';

/** This package's own package.json is the baseline: projects inherit the given fields from it. */
export class PackageManifest {
  readonly #files: TextFiles;
  readonly #sourceDir: string;
  readonly #inherited: string[];
  /** The field that says which contract version a project was configured for. The author declares the mount in it too. */
  readonly #marker: string;

  constructor(files: TextFiles, sourceDir: string, inherited: string[], marker: string) {
    this.#files = files;
    this.#sourceDir = sourceDir;
    this.#inherited = inherited;
    this.#marker = marker;
  }

  fields(): string[] {
    return [...this.#inherited, this.#marker];
  }

  contractVersion(): string {
    return this.read(this.#sourceDir).version;
  }

  /** What a project's package.json has in the marker field: the contract version, and what the author declared. */
  marker(manifest: Record<string, any>): Record<string, unknown> {
    const marker = manifest[this.#marker];
    return typeof marker === 'object' && marker !== null && !Array.isArray(marker) ? marker : {};
  }

  read(dir: string): Record<string, any> {
    return JSON.parse(this.#files.read(join(dir, 'package.json')));
  }

  /**
   * Removes dropped fields and publish registries, then replaces or adds each inherited field, the marker
   * and the publish access; the rest is kept as it is.
   */
  apply(dir: string, dropped: string[]): void {
    const manifest = this.#withoutPublishRegistries(this.read(dir));
    const kept = Object.entries(manifest).filter(([field]) => !dropped.includes(field));
    const publishConfig = { ...manifest.publishConfig, access: this.#access() };
    this.#write(dir, { ...Object.fromEntries(kept), ...this.#baseline(this.marker(manifest)), publishConfig });
  }

  set(dir: string, fields: Record<string, unknown>): void {
    this.#write(dir, { ...this.read(dir), ...fields });
  }

  /** These would override the registries in .npmrc when the project is published. */
  #withoutPublishRegistries(manifest: Record<string, any>): Record<string, any> {
    const { publishConfig, ...rest } = manifest;
    const entries = Object.entries(publishConfig ?? {});
    const kept = entries.filter(([key]) => !/^(?:@[^:]+:)?registry$/.test(key));
    if (kept.length === entries.length) return manifest;
    return kept.length === 0 ? rest : { ...manifest, publishConfig: Object.fromEntries(kept) };
  }

  /** Projects are published as publicly, or as privately, as this package. */
  #access(): string {
    const access = this.read(this.#sourceDir).publishConfig?.access;
    if (access !== 'public' && access !== 'restricted') {
      throw new Error('cf-infra-app: publishConfig.access in its own package.json must be "public" or "restricted"');
    }
    return access;
  }

  #baseline(marker: Record<string, unknown>): Record<string, unknown> {
    const own = this.read(this.#sourceDir);
    // pnpm leaves packageManager out when it packs, which must not go unnoticed in a published version.
    const missing = this.#inherited.filter((field) => own[field] === undefined);
    if (missing.length > 0) throw new Error(`cf-infra-app: its own package.json has no ${missing.join(', ')}`);
    return { ...Object.fromEntries(this.#inherited.map((field) => [field, own[field]])), [this.#marker]: { ...marker, contract: own.version } };
  }

  /** Keeps the project's indentation, and its exact text when no value changes. */
  #write(dir: string, manifest: Record<string, unknown>): void {
    const path = join(dir, 'package.json');
    const current = this.#files.read(path);
    if (JSON.stringify(JSON.parse(current)) === JSON.stringify(manifest)) return;
    const indent = /^\{\n([ \t]+)"/.exec(current)?.[1] ?? '  ';
    this.#files.write(path, `${JSON.stringify(manifest, null, indent)}\n`);
  }
}
