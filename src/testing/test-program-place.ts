/**
 * For testing only.
 * Where programs of an app are.
 */
export interface TestProgramPlace {
  /** The full path of the package or folder. */
  readonly dir: string;
  /** Relative to it, as in a `FoundProgram`. */
  readonly path: string;
}
