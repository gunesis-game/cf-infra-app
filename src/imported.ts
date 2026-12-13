/** What a name in a file was imported as. */
export interface Imported {
  /** Relative to the project, with forward slashes, such as "src/players.ts". */
  readonly file: string;
  /** The name in that file, or "default". */
  readonly name: string;
}
