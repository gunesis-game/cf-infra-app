import type { Identity } from '../contract/identity.ts';

/**
 * For testing only.
 * How the test root runs projects from their folders on the developer's machine.
 */
export interface TestRootSettings {
  /** The folders of the projects to run, each with a configured working tree. */
  readonly projects: string[];
  /** The port on localhost. 0 lets the system choose a free one. */
  readonly port: number;
  /** The user of every request, and of every message that the test root sends for a program that is not an app. */
  readonly identity: Identity;
  /** Where the folders and the files of the users of the apps are, one per package and interface name, and their shared files, one per channel and interface name. They are kept between runs. */
  readonly dataDir: string;
  /** Empties the folders, the files of the users and the shared files of these projects before they start. */
  readonly clear: boolean;
  /** Creates a new instance for every request and message, except of an app with folders or child processes, so that state kept in fields shows up. */
  readonly freshInstances: boolean;
  /**
   * How many milliseconds an instance has for `beforeStop` when it is stopped as planned, 10 000 by default. `close()`
   * waits that long at most, also for requests that are being answered.
   */
  readonly gracePeriod?: number;
}
