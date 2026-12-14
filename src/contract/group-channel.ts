import type { Bootstrap } from './bootstrap.ts';

/**
 * Implement this instead of `Bootstrap` to put the app on a channel with any number of subscribers. Each gets every
 * message, and the first answer goes back to the sender. Later answers are dropped.
 *
 * A subscriber is a running instance of the app. A message is a request that arrives through `handle`, like any other.
 * A channel only has rules for delivery: what the app does with a message is its own decision. What the channel is
 * called, and when a running app is subscribed to it, is up to the root. It is not tied to users or places: everyone
 * who is subscribed gets the message.
 *
 * - `context.identity` is the sender, verified by the root and never taken from the message. That can be someone else
 *   than the user of the place where the app runs, so the app decides whether to act.
 * - Every subscriber handles the message, so work that changes something can happen more than once. Dropping an answer
 *   does not undo that work.
 * - Every subscriber sees the whole message and who sent it.
 * - Nothing is kept. If nobody is subscribed, the sender is told so at once, and the message is not delivered later.
 */
export interface GroupChannel extends Bootstrap {}
