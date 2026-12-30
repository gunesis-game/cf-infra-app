/** The class of a package that the root has to create. */
export interface WiredClass {
  readonly name: string;
  /** Relative to the package, such as "src/app.ts". The class is its only export. */
  readonly file: string;
  /** What to pass to its constructor, in this order: "Mount", or the names of the interfaces in `producers`, `consumer`, `folders`, `userFiles`, `sharedUserFiles` and `childProcesses`. */
  readonly takes: string[];
}
