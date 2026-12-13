import type { ConstructorParameter } from './constructor-parameter.ts';

/** An exported class of a project that implements contract interfaces. */
export interface FoundClass {
  /** Empty if the class has no name. */
  readonly name: string;
  /** Relative to the project, with forward slashes, such as "src/players.ts". */
  readonly file: string;
  readonly implemented: string[];
  readonly parameters: ConstructorParameter[];
}
