/** An interface of an app that the root implements, as the root gets to see it. */
export interface FoundInterface {
  readonly name: string;
  /** Relative to the package, with forward slashes, such as "src/notes.ts". */
  readonly file: string;
}
