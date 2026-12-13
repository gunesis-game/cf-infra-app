import type { FoundNeed } from './found-need.ts';

export interface NeedReport {
  readonly problems: string[];
  readonly needs: FoundNeed[];
}
