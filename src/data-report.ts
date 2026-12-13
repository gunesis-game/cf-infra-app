import type { DeclaredHydration } from './declared-hydration.ts';
import type { FoundData } from './found-data.ts';
import type { FoundStore } from './found-store.ts';
import type { ImplementingClass } from './implementing-class.ts';

export interface DataReport {
  readonly problems: string[];
  readonly data: FoundData[];
  readonly hydrations: DeclaredHydration[];
  readonly stores: FoundStore[];
  readonly classes: ImplementingClass[];
}
