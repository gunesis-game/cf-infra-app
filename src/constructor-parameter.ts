import type { Imported } from './imported.ts';

/** One parameter of a constructor. */
export interface ConstructorParameter {
  readonly text: string;
  /** Where its type comes from, if the parameter only has a name and a type, and that type was imported from the project. */
  readonly type: Imported | undefined;
}
