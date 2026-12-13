/** A class of an app that the root has to create. */
export interface WiredClass {
  readonly name: string;
  /** Relative to the package, such as "src/players.ts". The class is its only export. */
  readonly file: string;
  /** What to pass to its constructor, in this order: "Mount", or the names of classes that were created before it. */
  readonly takes: string[];
}
