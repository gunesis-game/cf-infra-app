import type { FoundData } from './found-data.ts';
import type { WiredClass } from './wired-class.ts';

/** What the root needs to create an app. */
export interface Wiring {
  readonly app: WiredClass;
  /** The data that the root keeps for the app. The app is stateless if there is none. */
  readonly stateful: FoundData[];
}
