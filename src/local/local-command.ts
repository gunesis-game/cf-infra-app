import type { LocalArguments } from './local-arguments.ts';
import type { LocalRoot } from './local-root.ts';
import type { LocalRootSettings } from './local-root-settings.ts';

/**
 * Starts the local root when the package's entry point is run as a command, and does nothing when pnpm loads it. A
 * signal to stop, such as the one that `node --watch` sends before a restart, closes the root first, so that the apps
 * get `beforeStop`. A second one stops at once.
 */
export class LocalCommand {
  readonly #arguments: LocalArguments;
  readonly #serve: (settings: LocalRootSettings) => Promise<LocalRoot>;
  readonly #console: Console;
  readonly #process: NodeJS.Process;
  readonly #signals: NodeJS.Signals[];
  #stopping = false;

  constructor(localArguments: LocalArguments, serve: (settings: LocalRootSettings) => Promise<LocalRoot>, console: Console, process: NodeJS.Process, signals: NodeJS.Signals[]) {
    this.#arguments = localArguments;
    this.#serve = serve;
    this.#console = console;
    this.#process = process;
    this.#signals = signals;
  }

  async run(main: boolean, args: string[]): Promise<void> {
    if (!main) return;
    const root = await this.#serve(this.#arguments.read(args));
    for (const signal of this.#signals) this.#process.on(signal, () => void this.#stop(root, signal));
    this.#console.info(root.report().join('\n'));
  }

  async #stop(root: LocalRoot, signal: NodeJS.Signals): Promise<void> {
    if (this.#stopping) {
      this.#process.exit(1);
      return;
    }
    this.#stopping = true;
    this.#console.info(`[cf-infra-app] ${signal}: stopping the apps; send it again to stop at once`);
    try {
      await root.close();
      this.#process.exit(0);
    } catch (error) {
      this.#console.error('[cf-infra-app]', error);
      this.#process.exit(1);
    }
  }
}
