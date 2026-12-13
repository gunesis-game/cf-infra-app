/** An interface of an app that brings saved data back to it. */
export interface FoundHydration {
  readonly name: string;
  /** Relative to the package, with forward slashes, such as "src/saved-orders.ts". */
  readonly file: string;
  /** The name of the interface whose data it brings back. */
  readonly stateful: string;
}
