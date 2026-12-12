export interface ExportsReport {
  readonly problems: string[];
  /** The package.json "exports" that give the root each implemented interface. */
  readonly exports: Record<string, string>;
}
