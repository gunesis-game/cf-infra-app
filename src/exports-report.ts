import type { Wiring } from './wiring.ts';

export interface ExportsReport {
  readonly problems: string[];
  /** The package.json "exports" that give the root the classes that it creates. */
  readonly exports: Record<string, string>;
  /** Only meaningful without problems. */
  readonly wiring: Wiring | undefined;
}
