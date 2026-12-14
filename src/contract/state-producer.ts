import type { Context } from './context.ts';

/**
 * Sends state to a channel. The root implements this, never the app: an author only names the channel, with a fixed
 * text, in an exported interface without members of its own, in a file of `src/` other than the app's class:
 *
 *   export interface Notes extends StateProducer<'notes'> {}
 *
 * An app may have any number of these, and the constructor of its class takes each exactly once. The app does not have
 * to be on a channel itself, and does not know whether this one is a `GroupChannel` or a `HubChannel`.
 */
export interface StateProducer<Channel extends string> {
  /**
   * Sends the state to whoever is subscribed to the channel now, and returns the answer, which can be anything, also
   * one with an error status. Returns undefined if nobody is subscribed: nobody got the state, and it is not kept.
   *
   * The state is text or bytes of any form. The root does not look at it, check it or change it.
   * Pass the same `context` that `handle` got, not a copy, because its user is the sender. That is also so if it is
   * the context of a message: the app then sends on behalf of whoever sent that one.
   *
   * Throws an error if somebody is subscribed but no answer came, for example because the subscriber stopped or threw
   * an error. It may have handled the state or not.
   */
  produce(context: Context, state: string | Uint8Array): Promise<Response | undefined>;
}
