/** Where a `StateStore` keeps its files. The root provides this; both are full paths of folders that exist. */
export interface StateFolders {
  /** For the data itself. The same files are there after a restart and for the next version. */
  readonly data: string;
  /** For copies that can be restored. It can be a synchronised folder, so never keep files here that are in use. */
  readonly backup: string;
}
