/**
 * Where an app is deployed, and what it can rely on there.
 * Set once, when the app is deployed, and unchangeable while it runs, by the app and by the root.
 * Only a new version of the app can declare something else.
 *
 * `readonly` is gone at run time, so the root's implementation must enforce this: it takes the values when it is
 * created, and throws an error when a property is assigned, added, replaced or deleted.
 */
export interface Mount {
  /**
   * The real address of the app. The path is the one the author declared. The rest, such as the host, is the root's,
   * whatever the author wrote there, and can differ in a later deployment, so never store or hard-code it.
   * `new URL('list', mount.pathUrl)` is an address inside the app.
   * The root must return a new URL each time this is read, because even a frozen URL can be modified.
   */
  readonly pathUrl: URL;
  /**
   * 'stateless': any request may reach a new instance, so nothing in memory is kept.
   * 'stateful':  every request reaches the same instance, which keeps its memory while it runs.
   *              It can restart, and then starts empty.
   * This does not hold or give access to any data. An app that declared 'stateless' may be run as 'stateful',
   * but never the other way round.
   */
  readonly state: 'stateless' | 'stateful';
}
