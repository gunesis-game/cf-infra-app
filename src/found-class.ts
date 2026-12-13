import type { ConstructorParameter } from './constructor-parameter.ts';

/** An exported class of a project that the root creates, because of the interface it implements. */
export interface FoundClass {
  /** Empty if the class has no name. */
  readonly name: string;
  /** Relative to the project, with forward slashes, such as "src/app.ts". */
  readonly file: string;
  /** The names of the interfaces that make the root create it. */
  readonly implemented: string[];
  readonly parameters: ConstructorParameter[];
}
