import type { StateField } from './contract/state-field.ts';

/** An interface of an app that describes the data it keeps. */
export interface FoundData {
  /** Identifies the stored data. */
  readonly name: string;
  /** Relative to the package, with forward slashes, such as "src/orders.ts". */
  readonly file: string;
  /** What an item looks like, without the fields that are added to every item. */
  readonly fields: StateField[];
}
