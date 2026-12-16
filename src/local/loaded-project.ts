import type { Bootstrap } from '../contract/bootstrap.ts';
import type { Wiring } from '../wiring.ts';

/** A project from its working tree, checked and ready to be created. */
export interface LoadedProject {
  readonly dir: string;
  /** The name of the package. */
  readonly name: string;
  /** The path of `pathUrl`, such as "/notes/". */
  readonly path: string;
  readonly wiring: Wiring;
  readonly App: new (...values: unknown[]) => Bootstrap;
}
