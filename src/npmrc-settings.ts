import { join } from 'node:path';
import type { TextFiles } from './text-files.ts';

/** This package's .npmrc, which is the authority for every setting it contains. */
export class NpmrcSettings {
  readonly #files: TextFiles;
  readonly #sourceDir: string;
  readonly #fileName = '.npmrc';
  /** pnpm never packs a file called .npmrc, so the published package has it under this name. */
  readonly #publishedName = 'npmrc';
  readonly #credential = /(?:^|:)(?:_auth|_authToken|_password|username|email|cert|key|certfile|keyfile|tokenHelper)$/i;

  constructor(files: TextFiles, sourceDir: string) {
    this.#files = files;
    this.#sourceDir = sourceDir;
  }

  keys(): string[] {
    return [...this.#settings(this.text()).keys()];
  }

  /** The text to publish. Throws if it would hand this package's credentials to every project. */
  text(): string {
    const path = [this.#fileName, this.#publishedName]
      .map((name) => join(this.#sourceDir, name))
      .find((candidate) => this.#files.exists(candidate));
    if (path === undefined) throw new Error(`cf-infra-app: its own ${this.#fileName} is missing`);
    const text = this.#files.read(path);
    for (const [key, line] of this.#settings(text)) {
      const value = line.slice(line.indexOf('=') + 1).trim();
      if (this.#credential.test(key) && !/^(['"]?)\$\{\w+\}\1$/.test(value)) {
        throw new Error(`cf-infra-app: ${this.#fileName} must not contain the credential "${key}"; it is copied to every project`);
      }
    }
    return text;
  }

  /** Brings the project's .npmrc in line with this package's. */
  apply(dir: string, dropped: string[]): void {
    const path = join(dir, this.#fileName);
    const project = this.#files.exists(path) ? this.#files.read(path) : '';
    this.#files.write(path, this.merge(project, this.text(), dropped));
  }

  /** Removes dropped settings, then replaces or adds each authority setting; the rest, such as tokens, is kept as it is. */
  merge(project: string, authority: string, dropped: string[] = []): string {
    const settings = this.#settings(authority);
    const pending = new Map(settings);
    const merged: string[] = [];
    for (const line of this.#lines(project)) {
      const key = this.#key(line);
      if (key === undefined || (!settings.has(key) && !dropped.includes(key))) {
        merged.push(line);
      } else if (pending.has(key)) {
        merged.push(pending.get(key) ?? '');
        pending.delete(key);
      }
      // Otherwise it was dropped, or repeats a setting; the last one would win, so it cannot stay.
    }
    return [...merged, ...pending.values()].map((line) => `${line}\n`).join('');
  }

  #settings(text: string): Map<string, string> {
    const settings = new Map<string, string>();
    for (const line of this.#lines(text)) {
      const key = this.#key(line);
      if (key !== undefined) settings.set(key, line.trim());
    }
    return settings;
  }

  #lines(text: string): string[] {
    const trimmed = text.replace(/^\uFEFF/, '').replace(/\n$/, '');
    return trimmed === '' ? [] : trimmed.split('\n');
  }

  #key(line: string): string | undefined {
    const text = line.trim();
    if (text === '' || text.startsWith('#') || text.startsWith(';')) return undefined;
    // Settings after a section header would belong to the section and be ignored.
    if (text.startsWith('[')) throw new Error(`cf-infra-app: cannot read this line of ${this.#fileName}: ${text}`);
    return text.split('=', 1)[0].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
}
