import type { FoundInterface } from './found-interface.ts';
import type { FoundProgram } from './found-program.ts';

/** The interface with which an app asks to start child processes. */
export interface FoundChildProcesses extends FoundInterface {
  /** Everything that may run because of the app. There is at least one. */
  readonly programs: FoundProgram[];
}
