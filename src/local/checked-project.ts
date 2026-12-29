import type { Wiring } from '../wiring.ts';

/** A project from its working tree that complies. None of its code has run yet. */
export interface CheckedProject {
  readonly dir: string;
  /** The name of the package. */
  readonly name: string;
  /** The path of `pathUrl`, such as "/notes/". */
  readonly path: string;
  readonly wiring: Wiring;
}
