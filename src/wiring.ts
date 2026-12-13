import type { FoundData } from './found-data.ts';
import type { WiredClass } from './wired-class.ts';

/** What the root needs to create an app. */
export interface Wiring {
  readonly app: WiredClass;
  /** The data that is kept for the app. Empty if there is none. */
  readonly stateful: FoundData[];
  /** Only there if this package is the state store: the class that keeps the data of all apps. */
  readonly stateStore?: WiredClass;
}
