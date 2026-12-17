import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The folders of the apps, under one data folder: one per package and interface name, kept between runs. The files of
 * the users are in a folder of their own there, whose name no package can have, with one folder per user below it.
 */
export class LocalFolders {
  readonly #dataDir: string;
  readonly #usersDir = '.user-files';

  constructor(dataDir: string) {
    this.#dataDir = dataDir;
  }

  /** The full path of a folder that exists. */
  path(packageName: string, name: string): string {
    const path = join(this.#package(this.#dataDir, packageName), name);
    mkdirSync(path, { recursive: true });
    return path;
  }

  /** The full path of the folder for the files of a user, which may not exist yet. */
  userFiles(packageName: string, name: string, user: string): string {
    return join(this.#package(this.#user(user), packageName), name);
  }

  /** Also removes the files of every user of the package. */
  clear(packageName: string): void {
    rmSync(this.#package(this.#dataDir, packageName), { recursive: true, force: true });
    const users = join(this.#dataDir, this.#usersDir);
    if (!existsSync(users)) return;
    for (const user of readdirSync(users)) rmSync(this.#package(join(users, user), packageName), { recursive: true, force: true });
  }

  /** A hash, because a user ID can have any characters, and a folder name on Windows ignores case. */
  #user(user: string): string {
    return join(this.#dataDir, this.#usersDir, createHash('sha256').update(user).digest('hex'));
  }

  /** A scoped name, such as "@scope/name", becomes two folders. */
  #package(dir: string, packageName: string): string {
    return join(dir, ...packageName.split('/'));
  }
}
