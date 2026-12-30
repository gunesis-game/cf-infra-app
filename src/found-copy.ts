import type { Imported } from './imported.ts';

/** A place in the source that copies a file to or from a folder. */
export interface FoundCopy {
  /** Relative to the package, with forward slashes, such as "src/app.ts". */
  readonly file: string;
  /** The type of the field that is used. */
  readonly type: Imported;
  /** What is called, such as "this.#album.save". */
  readonly call: string;
}
