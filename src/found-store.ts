import type { FoundNeed } from './found-need.ts';

/** The interface that lets an app keep the data of all apps. */
export interface FoundStore {
  readonly name: string;
  /** Relative to the package, with forward slashes, such as "src/files.ts". */
  readonly file: string;
  readonly needs: FoundNeed[];
}
