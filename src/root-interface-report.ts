import type { FoundCopy } from './found-copy.ts';
import type { ImplementingClass } from './implementing-class.ts';
import type { RootInterface } from './root-interface.ts';

export interface RootInterfaceReport {
  readonly problems: string[];
  readonly interfaces: RootInterface[];
  readonly classes: ImplementingClass[];
  /** Where the file copies files to or from a folder, if what it calls has a type that it imports. */
  readonly copies: FoundCopy[];
}
