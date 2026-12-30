import type { TestArguments } from './test-arguments.ts';
import type { TestRoot } from './test-root.ts';
import type { TestRootSettings } from './test-root-settings.ts';

/**
 * For testing only.
 * Starts the test root when the package's entry point is run as a command, and does nothing when pnpm loads it. A
 * signal to stop, such as the one that `node --watch` sends before a restart, closes the root first, so that the apps
 * get `beforeStop`. A second one stops at once.
 */
export class TestCommand {
  readonly #arguments: TestArguments;
  readonly #startTestRoot: (settings: TestRootSettings) => Promise<TestRoot>;
  readonly #console: Console;
  readonly #process: NodeJS.Process;
  readonly #signals: NodeJS.Signals[];
  #stopping = false;

  constructor(testArguments: TestArguments, startTestRoot: (settings: TestRootSettings) => Promise<TestRoot>, console: Console, process: NodeJS.Process, signals: NodeJS.Signals[]) {
    this.#arguments = testArguments;
    this.#startTestRoot = startTestRoot;
    this.#console = console;
    this.#process = process;
    this.#signals = signals;
  }

  async run(main: boolean, args: string[]): Promise<void> {
    if (!main) return;
    const root = await this.#startTestRoot(this.#arguments.read(args));
    for (const signal of this.#signals) this.#process.on(signal, () => void this.#stop(root, signal));
    this.#console.info('[cf-infra-app test root] for testing only; this is not the real root');
    this.#console.info(root.report().join('\n'));
  }

  async #stop(root: TestRoot, signal: NodeJS.Signals): Promise<void> {
    if (this.#stopping) {
      this.#process.exit(1);
      return;
    }
    this.#stopping = true;
    this.#console.info(`[cf-infra-app test root] ${signal}: stopping the apps; send it again to stop at once`);
    try {
      await root.close();
      this.#process.exit(0);
    } catch (error) {
      this.#console.error('[cf-infra-app test root]', error);
      this.#process.exit(1);
    }
  }
}
