import type { Identity } from '../contract/identity.ts';
import type { FoundChannel } from '../found-channel.ts';

/** A running app that is subscribed to a channel, or wants to be. */
export interface ChannelSubscriber {
  /** The name of its package. */
  readonly name: string;
  readonly channel: FoundChannel;
  /** Gives the app a message, and returns its answer. Throws an error if it has none. */
  deliver(state: string | Uint8Array, identity: Identity, senderApp: string | undefined): Promise<Response>;
}
