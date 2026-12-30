import type { Identity } from '../contract/identity.ts';

/** What the local root knows about a shared file. */
export interface SharedEntry {
  /** Also the name of the file with the contents. */
  readonly revision: string;
  readonly size: number;
  readonly savedBy: Identity;
  /** In milliseconds since 1970. */
  readonly savedAt: number;
}
