import type { Identity } from '../contract/identity.ts';

/**
 * For testing only.
 * What the test root knows about a shared file.
 */
export interface TestSharedEntry {
  /** Also the name of the file with the contents. */
  readonly revision: string;
  readonly size: number;
  readonly savedBy: Identity;
  /** In milliseconds since 1970. */
  readonly savedAt: number;
}
