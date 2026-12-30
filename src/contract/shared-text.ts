/** What `SharedUserFiles.read` returns. */
export interface SharedText {
  readonly text: string;
  /** Stands for the file as it was read. See `SharedUserFiles`. */
  readonly revision: string;
}
