import type { FoundProgram } from './found-program.ts';

export interface ProgramReport {
  readonly programs: FoundProgram[];
  /** What cannot be read, as the author wrote it. */
  readonly unreadable: string[];
}
