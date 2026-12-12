import { join } from 'node:path';
import type { Applied } from './applied.ts';
import type { TextFiles } from './text-files.ts';

/** Stores, inside a configured project, what was applied to it. */
export class AppliedRecord {
  readonly #files: TextFiles;
  readonly #path: string;

  constructor(files: TextFiles, path: string) {
    this.#files = files;
    this.#path = path;
  }

  read(dir: string): Applied | undefined {
    const path = join(dir, this.#path);
    if (!this.#files.exists(path)) return undefined;
    const value = this.#parse(this.#files.read(path));
    if (!this.#isApplied(value)) throw new Error(`cf-infra-app: ${this.#path} is damaged; restore it from version control`);
    return value;
  }

  write(dir: string, applied: Applied): void {
    this.#files.write(join(dir, this.#path), `${JSON.stringify(applied, null, 2)}\n`);
  }

  #parse(text: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }

  /** File names are checked strictly because cleanup deletes the files they name. */
  #isApplied(value: unknown): value is Applied {
    if (value === null || typeof value !== 'object') return false;
    const { files, settings, npmrc, fields } = value as Partial<Applied>;
    return (
      files !== null && typeof files === 'object' && !Array.isArray(files) &&
      Object.entries(files).every(([name, hash]) => /^[\w-][\w.-]*\.ts$/.test(name) && typeof hash === 'string') &&
      [settings, npmrc, fields].every((names) => Array.isArray(names) && names.every((name) => typeof name === 'string'))
    );
  }
}
