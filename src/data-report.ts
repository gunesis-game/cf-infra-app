import type { FoundData } from './found-data.ts';
import type { ImplementingClass } from './implementing-class.ts';

export interface DataReport {
  readonly problems: string[];
  readonly data: FoundData[];
  readonly classes: ImplementingClass[];
}
