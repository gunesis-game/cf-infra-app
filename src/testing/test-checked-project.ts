import type { Wiring } from '../wiring.ts';

/**
 * For testing only.
 * A project from its working tree that complies. None of its code has run yet.
 */
export interface TestCheckedProject {
  readonly dir: string;
  /** The name of the package. */
  readonly name: string;
  /** The path of `pathUrl`, such as "/notes/". */
  readonly path: string;
  readonly wiring: Wiring;
}
