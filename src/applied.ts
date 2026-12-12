/** What was last applied to a project, so that a later version can clean it up. */
export interface Applied {
  /** Interface file names and the hash of each file's text. */
  readonly files: Record<string, string>;
  /** Names of the workspace settings. */
  readonly settings: string[];
  /** Names of the .npmrc settings. */
  readonly npmrc: string[];
  /** Names of the package.json fields, not counting the generated exports. */
  readonly fields: string[];
}
