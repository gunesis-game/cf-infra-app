import type { FoundNeed } from './found-need.ts';

/** The interface that makes an app the one that keeps the data of all apps. */
export interface FoundStore {
  readonly name: string;
  /** Relative to the package, with forward slashes, such as "src/files.ts". */
  readonly file: string;
  readonly needs: FoundNeed[];
}
