import type { Context } from './context.ts';
import type { StateDescription } from './state-description.ts';

/**
 * Brings the requests for the data of all apps to the one running app that keeps it, the state keeper. An app that
 * takes a `Stateful` wants to keep data; an app that takes a `StateStore` can keep it. Most apps never use this.
 *
 * An app is the state keeper because it runs, not because it is installed. Any number of apps may take a `StateStore`,
 * but at most one is the state keeper at a time. While it runs, another one that is started does not take its place:
 * that one gets no requests for data, and only answers its own pages. It does not take over by itself either when the
 * state keeper stops: there is none until someone starts one. A restart or a new version of the state keeper in the
 * same place keeps its place.
 *
 * The root implements this, never the app: the author only declares what the app needs to keep data in its own way,
 * in an exported interface without members of its own, in a file of `src/` other than the app's class:
 *
 *   export interface Files extends StateStore<{ data: Folder; backup: Folder }> {}
 *
 * The author chooses the names, and may need nothing: `StateStore<{}>`. `Folder` is the only kind of need. The name
 * of a need identifies it, so a renamed one gives an empty folder; the interface can be renamed safely.
 * A package has at most one of these interfaces, and the constructor of its Bootstrap class takes it exactly once.
 *
 * How data is kept is the decision of the author. The root does not choose or know it, and never reads, changes or
 * backs up the data. It can stop the app at any moment, also in the middle of a write, so write in a way that
 * survives that: with a database made for it, or to a new file that is then renamed over the old one.
 * At most one instance of the app uses the same folders at a time, so it is the only writer. An instance that is not the
 * state keeper has folders of its own. Folders belong to the place where the app runs, so in another place it starts
 * with the data that is there, which can be none.
 */
export interface StateStore<Needs> {
  /**
   * Returns which data the request is for, or undefined if it is for the app's own pages. It is always undefined
   * in an app that is not the state keeper now. Ask this first, because the URL of a request for data is one of the
   * app that sent it, and says nothing here.
   * Pass the same `context` that `handle` got, because it only answers for one that the root made, not for a copy.
   *
   * The app answers a request for data as described in `Stateful`, except for the status 503: the root answers that
   * if it cannot reach the app. It checks items against `fields`, gives each its `id`, takes `user` from
   * `context.identity`, and keeps the data of every combination of `app` and `name` apart.
   * It decides what that user may do, and answers 403 if it refuses. A `GET` of all items can leave out those that
   * the user may not see. The root has verified who the user is, but does not decide this.
   */
  describe(context: Context): StateDescription | undefined;
  /** What the author declared, under the same names. The app has access to this, and to nothing else outside itself. */
  readonly needs: Needs;
}
