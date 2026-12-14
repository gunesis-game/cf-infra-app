import type { ImplementingClass } from './implementing-class.ts';
import type { RootInterface } from './root-interface.ts';

export interface RootInterfaceReport {
  readonly problems: string[];
  readonly interfaces: RootInterface[];
  readonly classes: ImplementingClass[];
}
