import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** The folders of the apps, under one data folder: one per package and interface name, kept between runs. */
export class LocalFolders {
  readonly #dataDir: string;

  constructor(dataDir: string) {
    this.#dataDir = dataDir;
  }

  /** The full path of a folder that exists. */
  path(packageName: string, name: string): string {
    const path = join(this.#package(packageName), name);
    mkdirSync(path, { recursive: true });
    return path;
  }

  clear(packageName: string): void {
    rmSync(this.#package(packageName), { recursive: true, force: true });
  }

  /** A scoped name, such as "@scope/name", becomes two folders. */
  #package(packageName: string): string {
    return join(this.#dataDir, ...packageName.split('/'));
  }
}
