/**
 * Where an app is deployed, and what it can rely on there. A constructor that wants it takes it as a parameter.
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
   * 'stateful':  every request reaches the same instance. The root can replace it, and then carries over
   *              the data of its `Stateful` objects, but nothing else.
   * The root fills this in. It is always 'stateful' for an app that takes `Stateful` objects. An app without them
   * may be run either way. The memory of an app is never saved.
   */
  readonly state: 'stateless' | 'stateful';
}
