/** A folder that the app can read and write. Only the app does that: the root never touches what is in it. */
export interface Folder {
  /** A full path. The folder exists, and is the same one after a restart and for the next version. */
  readonly path: string;
}
