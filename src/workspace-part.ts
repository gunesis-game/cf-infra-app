/** A top-level setting of a workspace file or, without a key, the comments between two settings. */
export interface WorkspacePart {
  readonly key?: string;
  readonly text: string;
}
