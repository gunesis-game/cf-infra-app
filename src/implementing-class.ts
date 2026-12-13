import type { Imported } from './imported.ts';

/** A class of a project, exported or not, that implements interfaces of the project or the contract. */
export interface ImplementingClass {
  /** Empty if the class has no name. */
  readonly name: string;
  readonly file: string;
  readonly implemented: Imported[];
}
