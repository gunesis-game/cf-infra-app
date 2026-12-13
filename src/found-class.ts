import type { ConstructorParameter } from './constructor-parameter.ts';

/** The exported class of a project that implements the entry interface. */
export interface FoundClass {
  /** Empty if the class has no name. */
  readonly name: string;
  /** Relative to the project, with forward slashes, such as "src/app.ts". */
  readonly file: string;
  readonly parameters: ConstructorParameter[];
}
