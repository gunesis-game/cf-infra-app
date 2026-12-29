import type { Bootstrap } from '../contract/bootstrap.ts';
import type { CheckedProject } from './checked-project.ts';

/** A project from its working tree, checked and ready to be created. */
export interface LoadedProject extends CheckedProject {
  readonly App: new (...values: unknown[]) => Bootstrap;
}
