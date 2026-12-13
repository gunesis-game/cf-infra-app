/** An interface of an app that the root implements. */
export interface RootInterface {
  readonly name: string;
  /** Relative to the package, with forward slashes, such as "src/orders.ts". */
  readonly file: string;
  /** The interface of the contract that it extends. */
  readonly parent: string;
}
