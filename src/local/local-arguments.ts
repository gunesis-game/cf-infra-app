import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { LocalRootSettings } from './local-root-settings.ts';

/** Reads the settings of the local root from the command line, with defaults for what is not there. */
export class LocalArguments {
  readonly #defaults: LocalRootSettings;

  constructor(defaults: LocalRootSettings) {
    this.#defaults = defaults;
  }

  read(args: string[]): LocalRootSettings {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        port: { type: 'string' },
        user: { type: 'string' },
        email: { type: 'string' },
        data: { type: 'string' },
        clear: { type: 'boolean' },
        fresh: { type: 'boolean' },
        grace: { type: 'string' },
      },
    });
    const port = values.port === undefined ? this.#defaults.port : Number(values.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`cf-infra-app: --port ${values.port} is not a port`);
    const gracePeriod = values.grace === undefined ? this.#defaults.gracePeriod : Number(values.grace);
    if (gracePeriod !== undefined && !(Number.isInteger(gracePeriod) && gracePeriod >= 0)) throw new Error(`cf-infra-app: --grace ${values.grace} is not a number of milliseconds`);
    return {
      projects: positionals.length > 0 ? positionals.map((dir) => resolve(dir)) : this.#defaults.projects,
      port,
      identity: { user: values.user ?? this.#defaults.identity.user, email: values.email ?? this.#defaults.identity.email },
      dataDir: values.data === undefined ? this.#defaults.dataDir : resolve(values.data),
      clear: values.clear ?? this.#defaults.clear,
      freshInstances: values.fresh ?? this.#defaults.freshInstances,
      gracePeriod,
    };
  }
}
