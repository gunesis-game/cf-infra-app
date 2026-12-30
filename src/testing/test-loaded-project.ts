import type { Bootstrap } from '../contract/bootstrap.ts';
import type { TestCheckedProject } from './test-checked-project.ts';

/**
 * For testing only.
 * A project from its working tree, checked and ready to be created.
 */
export interface TestLoadedProject extends TestCheckedProject {
  readonly App: new (...values: unknown[]) => Bootstrap;
}
