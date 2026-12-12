import { join } from 'node:path';
import type { TextFiles } from './text-files.ts';

/** This package's own package.json is the baseline: projects inherit the given fields from it. */
export class PackageManifest {
  readonly #files: TextFiles;
  readonly #sourceDir: string;
  readonly #inherited: string[];

  constructor(files: TextFiles, sourceDir: string, inherited: string[]) {
    this.#files = files;
    this.#sourceDir = sourceDir;
    this.#inherited = inherited;
  }

  fields(): string[] {
    return this.#inherited;
  }

  read(dir: string): Record<string, any> {
    return JSON.parse(this.#files.read(join(dir, 'package.json')));
  }

  /** Removes dropped fields, then replaces or adds each inherited field; the rest is kept as it is. */
  apply(dir: string, dropped: string[]): void {
    const kept = Object.entries(this.read(dir)).filter(([field]) => !dropped.includes(field));
    this.#write(dir, { ...Object.fromEntries(kept), ...this.#baseline() });
  }

  setExports(dir: string, exports: Record<string, string>): void {
    this.#write(dir, { ...this.read(dir), exports });
  }

  #baseline(): Record<string, unknown> {
    const own = this.read(this.#sourceDir);
    // pnpm leaves packageManager out when it packs, which must not go unnoticed in a published version.
    const missing = this.#inherited.filter((field) => own[field] === undefined);
    if (missing.length > 0) throw new Error(`cf-infra-app: its own package.json has no ${missing.join(', ')}`);
    return Object.fromEntries(this.#inherited.map((field) => [field, own[field]]));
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
