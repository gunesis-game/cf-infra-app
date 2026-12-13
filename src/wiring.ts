import type { FoundData } from './found-data.ts';
import type { FoundHydration } from './found-hydration.ts';
import type { FoundStore } from './found-store.ts';
import type { WiredClass } from './wired-class.ts';

/** What the root needs to create an app. */
export interface Wiring {
  readonly app: WiredClass;
  /** The data that is kept for the app. Empty if there is none. */
  readonly stateful: FoundData[];
  /** The interfaces that bring saved data back to the app, each with the name of the one in `stateful`. Empty if there are none. */
  readonly hydration: FoundHydration[];
  /** Only there if this app keeps the data of all apps: the interface that brings it the requests, and what it needs. */
  readonly stateStore?: FoundStore;
}
