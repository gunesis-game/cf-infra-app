import type { Bootstrap } from './bootstrap.ts';

/**
 * Implement this instead of `Bootstrap` to put the app on a channel with one subscriber at a time. It gets every
 * message, and its answer goes back to the sender. A second one is refused as long as the first is there: it gets no
 * messages, but still runs and answers its own pages.
 *
 * A subscriber is a running instance of the app. A message is a request that arrives through `handle`, like any other.
 * A channel only has rules for delivery: what the app does with a message is its own decision. What the channel is
 * called, and when a running app is subscribed to it, is up to the root. It is not tied to users or places.
 *
 * - `context.identity` is the sender, verified by the root and never taken from the message. That can be someone else
 *   than the user of the place where the app runs, so the app decides whether to act.
 * - Nothing is kept. If nobody is subscribed, the sender is told so at once, and the message is not delivered later.
 *
 * An app that takes a `StateStore` must implement this.
 */
export interface HubChannel extends Bootstrap {}
