import type { StateField } from './contract/state-field.ts';

export interface ItemReport {
  readonly problems: string[];
  readonly fields: StateField[];
}
