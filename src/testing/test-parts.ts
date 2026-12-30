import type { Identity } from '../contract/identity.ts';
import type { Logger } from '../contract/logger.ts';
import { TestConsoleLogger } from './test-console-logger.ts';
import type { TestFileCopier } from './test-file-copier.ts';
import { TestFileFailures } from './test-file-failures.ts';
import { TestFileRules } from './test-file-rules.ts';
import { TestFolderCopies } from './test-folder-copies.ts';
import { TestFolderPaths } from './test-folder-paths.ts';
import type { TestKnownContexts } from './test-known-contexts.ts';
import type { TestLoadedProject } from './test-loaded-project.ts';
import { TestApp } from './test-app.ts';
import type { TestChannels } from './test-channels.ts';
import { TestConsumer } from './test-consumer.ts';
import type { TestFolders } from './test-folders.ts';
import { TestMount } from './test-mount.ts';
import { TestProducer } from './test-producer.ts';
import { TestSharedUserFiles } from './test-shared-user-files.ts';
import { TestUserFiles } from './test-user-files.ts';
import { TestMemoryQueue } from './test-memory-queue.ts';
import { TestSharedStore } from './test-shared-store.ts';
import type { TestTurns } from './test-turns.ts';

/**
 * For testing only.
 * Creates the objects that the test root gives an app: what its constructor takes, and a logger for each request.
 */
export class TestParts {
  readonly #identity: Identity;
  readonly #channels: TestChannels;
  readonly #contexts: TestKnownContexts;
  readonly #folders: TestFolders;
  readonly #copier: TestFileCopier;
  readonly #turns: TestTurns;
  readonly #console: Console;
  readonly #freshInstances: boolean;
  readonly #gracePeriod: number;
  readonly #defaultGracePeriod = 10_000;
  /** Per level and request, as on the real root. */
  readonly #messageLimit = 50;
  readonly #lengthLimit = 2000;

  constructor(identity: Identity, channels: TestChannels, contexts: TestKnownContexts, folders: TestFolders, copier: TestFileCopier, turns: TestTurns, console: Console, freshInstances: boolean, gracePeriod: number | undefined) {
    this.#identity = identity;
    this.#channels = channels;
    this.#contexts = contexts;
    this.#folders = folders;
    this.#copier = copier;
    this.#turns = turns;
    this.#console = console;
    this.#freshInstances = freshInstances;
    this.#gracePeriod = gracePeriod ?? this.#defaultGracePeriod;
    if (!Number.isFinite(this.#gracePeriod) || this.#gracePeriod < 0) throw new Error(`cf-infra-app test root: the grace period ${gracePeriod} is not a number of milliseconds`);
  }

  /** The app at its address, such as "http://localhost:8787/notes/". */
  app(project: TestLoadedProject, address: string): TestApp {
    const stopped = new AbortController();
    const values = project.wiring.app.takes.map((name) => this.#value(project, address, name, stopped.signal));
    // Only one instance may use the same folder, and an instance is not replaced while its programs are working.
    const fresh = this.#freshInstances && project.wiring.folders.length === 0 && project.wiring.childProcesses === undefined;
    return new TestApp(project, address, () => new project.App(...values), fresh, this.#identity, this.#contexts, this, this.#gracePeriod, stopped);
  }

  logger(name: string): Logger {
    const queues = [new TestMemoryQueue('info', this.#messageLimit), new TestMemoryQueue('warn', this.#messageLimit), new TestMemoryQueue('error', this.#messageLimit)] as const;
    return new TestConsoleLogger(name, ...queues, this.#console, this.#lengthLimit);
  }

  /** The contract makes sure that no two of these have the same name. */
  #value(project: TestLoadedProject, address: string, name: string, stopped: AbortSignal): unknown {
    const { name: packageName, wiring } = project;
    if (name === 'Mount') return new TestMount(address);
    if (name === wiring.consumer?.name) return new TestConsumer(this.#contexts);
    const producer = wiring.producers.find((one) => one.name === name);
    if (producer) return new TestProducer(producer.channel, packageName, this.#identity, this.#channels, this.#contexts);
    // The user where the app runs, as for a producer, and never the sender of a message.
    if (wiring.userFiles.some((one) => one.name === name)) {
      const dir = this.#folders.userFiles(packageName, name, this.#identity.user);
      return new TestUserFiles(dir, this.#copies(project, stopped), new TestFileRules(), this.#contexts, new TestFileFailures(this.#console), this.#turns);
    }
    if (wiring.channel && wiring.sharedUserFiles.some((one) => one.name === name)) {
      const store = new TestSharedStore(this.#folders.sharedFiles(wiring.channel.name, name), this.#turns);
      return new TestSharedUserFiles(store, this.#identity, this.#copies(project, stopped), new TestFileRules(), this.#contexts, new TestFileFailures(this.#console));
    }
    // The app starts the programs itself.
    if (name === wiring.childProcesses?.name) return Object.freeze({});
    return Object.freeze({ path: this.#folders.path(packageName, name) });
  }

  #copies({ name, wiring }: TestLoadedProject, stopped: AbortSignal): TestFolderCopies {
    const paths = new TestFolderPaths(wiring.folders.map((folder) => this.#folders.path(name, folder.name)));
    return new TestFolderCopies(paths, this.#folders.incoming(name), this.#copier, stopped);
  }
}
