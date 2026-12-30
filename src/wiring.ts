import type { FoundChannel } from './found-channel.ts';
import type { FoundChildProcesses } from './found-child-processes.ts';
import type { FoundInterface } from './found-interface.ts';
import type { FoundProducer } from './found-producer.ts';
import type { WiredClass } from './wired-class.ts';

/** What the root needs to create an app. */
export interface Wiring {
  readonly app: WiredClass;
  /** Not there if the app is on no channel. */
  readonly channel?: FoundChannel;
  /** The interfaces that send state to a channel. Empty if there are none. */
  readonly producers: FoundProducer[];
  /** The interface that gives the app what was sent to its channel. Not there if the app has none. */
  readonly consumer?: FoundInterface;
  /** The folders that the app needs. The name identifies each of them, also for later versions of the app. */
  readonly folders: FoundInterface[];
  /** The files of the user that the app needs. The name identifies each of them, also for later versions of the app. */
  readonly userFiles: FoundInterface[];
  /**
   * The files that the app has together with everyone on `channel`, which is always there if there are any. That name and
   * this one identify each of them, for every package.
   */
  readonly sharedUserFiles: FoundInterface[];
  /** The programs that may run because of the app. Not there if the app may not start any. */
  readonly childProcesses?: FoundChildProcesses;
}
