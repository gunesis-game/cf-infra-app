import type { Context } from './context.ts';
import type { Stateful } from './stateful.ts';

/**
 * Brings saved data back to the app's own code, for example after a restart. `Stateful` takes a request for data out
 * of the app; this is the way back. The root implements this, never the app: an author only names the interface
 * whose data comes back, in an exported interface without members of its own, in a file of `src/` other than the
 * app's class:
 *
 *   export interface SavedOrders extends Hydration<Orders> {}
 *
 * `Orders` is an interface of the same package that extends `Stateful`. Each of those can have one of these, and needs
 * none if the app only hands requests over. The constructor of the app's Bootstrap class takes each exactly once.
 */
export interface Hydration<Data extends Stateful<unknown>> {
  /**
   * Returns all items of that data that the user of `context` may see, the same ones as a `GET` without `id` gives.
   * An empty list means that there are none.
   *
   * Pass the same `context` that the app's `handle` got, not a copy. Only who the user is matters. The method, URL and
   * body of its request do not, and the body is not read, so the same `context` can still go to a `Stateful` object.
   * Ask again for every request: another user may see other items, and another instance may have changed them.
   *
   * Throws an error if the items could not be brought back, also if the state keeper refuses this user. That does not
   * mean that there are none, so do not start again with empty data then. If the app does not catch it, the root
   * answers 403 if the state keeper refused, and otherwise 503.
   * Items that an older version of the app stored may not match the description.
   */
  handle(context: Context): Promise<(NonNullable<Data['item']> & { readonly id: string; readonly user: string })[]>;
}
