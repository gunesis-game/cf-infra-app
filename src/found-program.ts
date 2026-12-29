/** One program that an app names, or all programs in a folder. */
export interface FoundProgram {
  /** Whether it is in a package that the app depends on, or in a folder of the app. */
  readonly from: 'package' | 'folder';
  /** The name of the package, or of the interface in `folders`. */
  readonly name: string;
  /**
   * Relative to that package or folder, with forward slashes, such as "bin/python.exe". `*` stands for any characters in
   * one part. If it is empty or ends with a slash, it is every program in that folder, and in the ones below it.
   */
  readonly path: string;
}
