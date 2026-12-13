import type { HeritageType } from './heritage-type.ts';

/** The part of a class or interface declaration before its body. */
export interface Heritage {
  readonly types: HeritageType[];
  /** Where the body starts, after its opening brace. */
  readonly body: number;
}
