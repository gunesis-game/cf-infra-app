import type { DataField } from './data-field.ts';

export interface ItemReport {
  readonly problems: string[];
  readonly fields: DataField[];
}
