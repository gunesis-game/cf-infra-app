import type { WiredClass } from './wired-class.ts';

export interface ExportsReport {
  readonly problems: string[];
  /** The package.json "exports" that give the root the class that implements the entry interface. */
  readonly exports: Record<string, string>;
  /** What the root has to create, in that order. Only meaningful without problems. */
  readonly wiring: WiredClass[];
}
