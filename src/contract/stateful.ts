/**
 * Implemented by a class that holds data an app keeps between requests. An app may have any number of them.
 * This is how an app keeps all its data: it decides what the data looks like and how it is read and changed,
 * and the root decides where and when it is saved.
 *
 * The root creates these classes, never the app, and passes them to the constructor of the app's Bootstrap class.
 * Their own constructors may only take `Mount`. The name of the class identifies its saved data, so a renamed class
 * starts empty.
 *
 * Saved data can be older than the last request, or missing, after a failure. The app is not told when it was saved,
 * so never promise a user that something is stored. All data has to fit in memory. Timers and open connections are lost.
 */
export interface Stateful {
  /**
   * Returns everything needed to carry on in a new instance, as plain data: what `structuredClone` can copy,
   * without class instances or functions. The root copies it at once, so it may be the object the class itself uses.
   *
   * The root saves all Stateful objects of an app together. It can do so whenever a request waits for something,
   * so make changes that belong together without an `await` in between.
   */
  save(): unknown;
  /**
   * Called once, before the app is created, if there is saved data. An older version of the app may have saved it,
   * so this must be able to read that too. It is not asynchronous, and neither is `save`.
   */
  restore(saved: unknown): void;
}
