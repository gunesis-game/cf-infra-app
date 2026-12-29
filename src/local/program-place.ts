/** Where programs of an app are. */
export interface ProgramPlace {
  /** The full path of the package or folder. */
  readonly dir: string;
  /** Relative to it, as in a `FoundProgram`. */
  readonly path: string;
}
