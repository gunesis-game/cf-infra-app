import { isDeepStrictEqual } from 'node:util';

/**
 * Finds settings that something outside the project's files overrides. pnpm applies command-line
 * options again after the hook, so the hook cannot correct them; the command has to be refused.
 */
export class OverrideChecker {
  /** Registries pnpm always adds by itself. */
  readonly #builtIn: Record<string, string>;

  constructor(builtIn: Record<string, string>) {
    this.#builtIn = builtIn;
  }

  /** Compares what pnpm is about to use with what this package requires. pnpm leaves out what is not set. */
  check(config: Record<string, unknown>, required: Record<string, unknown>): string[] {
    return Object.keys(required).filter((name) => {
      const actual = this.#normalize(config[name]);
      return actual !== undefined && !isDeepStrictEqual(actual, this.#normalize(required[name]));
    });
  }

  /** The order of a list and the built-in registries make no difference. */
  #normalize(value: unknown): unknown {
    if (Array.isArray(value)) return [...value].sort();
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).filter(([key, item]) => this.#builtIn[key] !== item));
  }
}
