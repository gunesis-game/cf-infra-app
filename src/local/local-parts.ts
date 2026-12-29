import type { Identity } from '../contract/identity.ts';
import type { Logger } from '../contract/logger.ts';
import { ConsoleLogger } from './console-logger.ts';
import type { FileCopier } from './file-copier.ts';
import { FolderPaths } from './folder-paths.ts';
import type { KnownContexts } from './known-contexts.ts';
import type { LoadedProject } from './loaded-project.ts';
import { LocalApp } from './local-app.ts';
import type { LocalChannels } from './local-channels.ts';
import { LocalConsumer } from './local-consumer.ts';
import { LocalFileShare } from './local-file-share.ts';
import type { LocalFolders } from './local-folders.ts';
import { LocalMount } from './local-mount.ts';
import type { LocalOffers } from './local-offers.ts';
import { LocalProducer } from './local-producer.ts';
import { LocalUserFiles } from './local-user-files.ts';
import { MemoryQueue } from './memory-queue.ts';

/** Creates the objects that the local root gives an app: what its constructor takes, and a logger for each request. */
export class LocalParts {
  readonly #identity: Identity;
  readonly #channels: LocalChannels;
  readonly #contexts: KnownContexts;
  readonly #folders: LocalFolders;
  readonly #offers: LocalOffers;
  readonly #copier: FileCopier;
  readonly #console: Console;
  readonly #freshInstances: boolean;
  readonly #gracePeriod: number;
  readonly #defaultGracePeriod = 10_000;
  /** Per level and request, as on the real root. */
  readonly #messageLimit = 50;
  readonly #lengthLimit = 2000;

  constructor(identity: Identity, channels: LocalChannels, contexts: KnownContexts, folders: LocalFolders, offers: LocalOffers, copier: FileCopier, console: Console, freshInstances: boolean, gracePeriod: number | undefined) {
    this.#identity = identity;
    this.#channels = channels;
    this.#contexts = contexts;
    this.#folders = folders;
    this.#offers = offers;
    this.#copier = copier;
    this.#console = console;
    this.#freshInstances = freshInstances;
    this.#gracePeriod = gracePeriod ?? this.#defaultGracePeriod;
    if (!Number.isFinite(this.#gracePeriod) || this.#gracePeriod < 0) throw new Error(`cf-infra-app: the grace period ${gracePeriod} is not a number of milliseconds`);
  }

  /** The app at its address, such as "http://localhost:8787/notes/". */
  app(project: LoadedProject, address: string): LocalApp {
    const stopped = new AbortController();
    const values = project.wiring.app.takes.map((name) => this.#value(project, address, name, stopped.signal));
    // Only one instance may use the same folder, and an instance is not replaced while its programs are working.
    const fresh = this.#freshInstances && project.wiring.folders.length === 0 && project.wiring.childProcesses === undefined;
    return new LocalApp(project, address, () => new project.App(...values), fresh, this.#identity, this.#contexts, this, this.#gracePeriod, stopped);
  }

  logger(name: string): Logger {
    const queues = [new MemoryQueue('info', this.#messageLimit), new MemoryQueue('warn', this.#messageLimit), new MemoryQueue('error', this.#messageLimit)] as const;
    return new ConsoleLogger(name, ...queues, this.#console, this.#lengthLimit);
  }

  /** The contract makes sure that no two of these have the same name. */
  #value({ name: packageName, wiring }: LoadedProject, address: string, name: string, stopped: AbortSignal): unknown {
    if (name === 'Mount') return new LocalMount(address);
    if (name === wiring.consumer?.name) return new LocalConsumer(this.#contexts);
    const producer = wiring.producers.find((one) => one.name === name);
    if (producer) return new LocalProducer(producer.channel, packageName, this.#identity, this.#channels, this.#contexts);
    // The user where the app runs, as for a producer, and never the sender of a message.
    if (wiring.userFiles.some((one) => one.name === name)) return new LocalUserFiles(this.#folders.userFiles(packageName, name, this.#identity.user), this.#contexts, this.#console);
    if (wiring.fileShares.some((one) => one.name === name)) {
      const paths = new FolderPaths(wiring.folders.map((folder) => this.#folders.path(packageName, folder.name)));
      return new LocalFileShare(paths, this.#folders.incoming(packageName), this.#offers, this.#copier, this.#contexts, stopped, this.#console);
    }
    // The app starts the programs itself.
    if (name === wiring.childProcesses?.name) return Object.freeze({});
    return Object.freeze({ path: this.#folders.path(packageName, name) });
  }
}
