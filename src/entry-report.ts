export interface EntryReport {
  readonly problems: string[];
  /** Names of the contract interfaces that the entry point's classes implement. */
  readonly implemented: string[];
}
