import type { DataField } from './data-field.ts';

/** An interface of an app that describes data, which the root keeps for it. */
export interface FoundData {
  /** Identifies the stored data. */
  readonly name: string;
  /** Relative to the package, with forward slashes, such as "src/orders.ts". */
  readonly file: string;
  /** What an item looks like, without the fields that the root adds. */
  readonly fields: DataField[];
}
