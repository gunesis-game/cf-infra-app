import type { LocalArguments } from './local-arguments.ts';
import type { LocalRoot } from './local-root.ts';
import type { LocalRootSettings } from './local-root-settings.ts';

/** Starts the local root when the package's entry point is run as a command, and does nothing when pnpm loads it. */
export class LocalCommand {
  readonly #arguments: LocalArguments;
  readonly #serve: (settings: LocalRootSettings) => Promise<LocalRoot>;
  readonly #console: Console;

  constructor(localArguments: LocalArguments, serve: (settings: LocalRootSettings) => Promise<LocalRoot>, console: Console) {
    this.#arguments = localArguments;
    this.#serve = serve;
    this.#console = console;
  }

  async run(main: boolean, args: string[]): Promise<void> {
    if (!main) return;
    const root = await this.#serve(this.#arguments.read(args));
    this.#console.info(root.report().join('\n'));
  }
}
