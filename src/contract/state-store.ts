import type { Context } from './context.ts';
import type { StateDescription } from './state-description.ts';

/**
 * Keeps the data of all apps. An ordinary app never implements this: one package does, for every app of a root,
 * in a class of its own next to the one that implements `Bootstrap`.
 *
 * The root creates the class itself, and gives its constructor `StateFolders` if it takes that, and nothing else.
 * The `Bootstrap` class of the package must not create it, and does not get it. A store must not depend on anything
 * else from the root, so that another root can use the same package with the same files.
 *
 * At most one instance exists at a time, because two would write to the same files. It can get many requests at the
 * same time, so keep nothing in fields that belongs to one request.
 */
export interface StateStore {
  /**
   * Answers a request that an app handed over to a `Stateful` object, as described there, except for the status 503:
   * the root answers that if it cannot reach the store.
   *
   * The store checks items against `state.fields`, gives each item its `id`, takes `user` from `context.identity`, and
   * keeps the data of every combination of `state.app` and `state.name` apart.
   *
   * The store decides what the user in `context.identity` may do, also from `state` and the data it has, and answers
   * 403 if it refuses. A `GET` of all items can leave out those that the user may not see. The root has verified who
   * the user is, but does not decide this.
   */
  handle(context: Context, state: StateDescription): Promise<Response>;
}
