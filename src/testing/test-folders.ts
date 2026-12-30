import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/**
 * For testing only.
 * The folders of the apps, under one data folder: one per package and interface name, kept between runs. The files of
 * the users are in a folder of their own there, whose name no package can have, with one folder per user below it. So are
 * the files that belong to everyone on a channel, with one folder per channel and interface name, and the files that apps
 * are copying, with one folder per package.
 */
export class TestFolders {
  readonly #dataDir: string;
  readonly #usersDir = '.user-files';
  readonly #sharedDir = '.shared-files';
  readonly #incomingDir = '.incoming';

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

  /** The full path of the folder for the shared files of a channel, which may not exist yet. */
  sharedFiles(channel: string, name: string): string {
    return join(this.#dataDir, this.#sharedDir, this.#hash(JSON.stringify([channel, name])));
  }

  /**
   * The full path of an empty folder for files that are not complete yet. What was in it is left from a sudden stop,
   * because at most one instance of an app with folders runs at a time.
   */
  incoming(packageName: string): string {
    const path = this.#package(join(this.#dataDir, this.#incomingDir), packageName);
    rmSync(path, { recursive: true, force: true });
    mkdirSync(path, { recursive: true });
    return path;
  }

  /** Removes the files of everyone on a channel, for every app that has them. */
  clearShared(channel: string, name: string): void {
    rmSync(this.sharedFiles(channel, name), { recursive: true, force: true });
  }

  /** Also removes the files of every user of the package. */
  clear(packageName: string): void {
    rmSync(this.#package(this.#dataDir, packageName), { recursive: true, force: true });
    const users = join(this.#dataDir, this.#usersDir);
    if (!existsSync(users)) return;
    for (const user of readdirSync(users)) rmSync(this.#package(join(users, user), packageName), { recursive: true, force: true });
  }

  #user(user: string): string {
    return join(this.#dataDir, this.#usersDir, this.#hash(user));
  }

  /** For a user ID or the name of a channel, which can have any characters. A folder name on Windows also ignores case. */
  #hash(text: string): string {
    return createHash('sha256').update(text).digest('hex');
  }

  /** A scoped name, such as "@scope/name", becomes two folders. */
  #package(dir: string, packageName: string): string {
    return join(dir, ...packageName.split('/'));
  }
}
