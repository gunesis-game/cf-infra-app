import type { Imported } from './imported.ts';

/** An interface that extends `Hydration` as it was written, before it is known whether the app has that data. */
export interface DeclaredHydration {
  readonly name: string;
  /** Relative to the package, with forward slashes, such as "src/saved-orders.ts". */
  readonly file: string;
  /** What is between its angle brackets, for the explanations. */
  readonly text: string;
  /** The type that it names, or undefined if it does not name exactly one. */
  readonly stateful: Imported | undefined;
}
