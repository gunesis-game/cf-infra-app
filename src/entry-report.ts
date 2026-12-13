import type { FoundClass } from './found-class.ts';

export interface EntryReport {
  readonly problems: string[];
  /** The classes that the file exports and the root creates. */
  readonly classes: FoundClass[];
}
