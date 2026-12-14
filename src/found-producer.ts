import type { FoundInterface } from './found-interface.ts';

/** An interface that lets an app send state to a channel. */
export interface FoundProducer extends FoundInterface {
  /** The name of the channel. The app does not say whether that is a group or a hub. */
  readonly channel: string;
}
