import type { Context } from './context.ts';

/**
 * Data that an app keeps between requests. The root implements this, never the app: an author only describes
 * one item, in an exported interface without members of its own, in a file of `src/` other than the app's class:
 *
 *   export interface Orders extends Stateful<{ product: string }> {}
 *
 * An item has only text, numbers, booleans, lists of those (`string[]`), and optional fields (`note?: string`).
 * It cannot have fields called `id` or `user`, because those are added to every item.
 *
 * An app may have any number of these interfaces. The root passes an instance of each to the constructor of the
 * app's Bootstrap class. The name of the interface identifies its data, so a renamed one starts empty.
 * To use the items in the app's own code, see `Hydration`.
 */
export interface Stateful<Item> {
  /**
   * Answers the request. It looks at the method and at `id` in the query, never at the path, so an app can use
   * any path for it. Items are sent and returned as JSON.
   *
   *   GET           all items that the user may see, each with its `id` and the `user` who added it, both text
   *   GET ?id=1     one item
   *   POST          adds an item
   *   PUT ?id=1     replaces an item
   *   DELETE ?id=1  removes an item
   *
   * The status is 400 for an item that does not match the description, 403 if the state keeper refuses this user, 404
   * for an unknown `id`, and 503 if the data cannot be reached now. `user` comes from `context.identity`.
   *
   * The state keeper is the running app that keeps the data of all apps. If none runs, the status is 503. It decides who
   * may read, add, change or remove which item. The app can refuse a request before it hands it over.
   * An app that reads the body of the request first must read a clone, because a body can only be read once.
   * Items that an older version of the app stored may not match the description.
   */
  handle(context: Context): Promise<Response>;
  /** Never there when the app runs. It only lets `Hydration` find out what an item looks like. */
  readonly item?: Item;
}
