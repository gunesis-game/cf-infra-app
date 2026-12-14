/** An interface of an app that the root implements. */
export interface RootInterface {
  readonly name: string;
  /** Relative to the package, with forward slashes, such as "src/notes.ts". */
  readonly file: string;
  /** The interface of the contract that it extends. */
  readonly parent: string;
  /** The name of the channel that it is for, or empty if it names none. */
  readonly channel: string;
}
