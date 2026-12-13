import type { Wiring } from './wiring.ts';

export interface ExportsReport {
  readonly problems: string[];
  /** The package.json "exports" that give the root the class that implements the entry interface. */
  readonly exports: Record<string, string>;
  /** Only meaningful without problems. */
  readonly wiring: Wiring | undefined;
}
