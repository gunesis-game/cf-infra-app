import type { Context } from './context.ts';

/**
 * The entry point of an app. The app's class implements exactly one interface: this one, or `GroupChannel` or
 * `HubChannel`, which extend it and also put the app on a channel. The root provides the rest.
 * The root creates the app, and gives its constructor what it asks for: every interface of the app that extends
 * `Stateful`, `Hydration` or `StateStore`, each exactly once, and `Mount` if it wants that. The order is free, and it
 * can take nothing else.
 *
 * One instance handles many requests, also at the same time, so keep nothing in fields that belongs to one request.
 * The root can replace an instance at any moment, and may create any number of them, also at the same time. Any of
 * them may get a request, and they do not share their fields. Only the data behind `Stateful` objects is kept, and
 * it is the same for every instance. `Hydration` objects bring it back to the code of the app.
 * The one exception is an app that takes a `StateStore`: at most one instance of it uses the same folders at a time.
 */
export interface Bootstrap {
  /** Answers the request, or hands it over to the `handle` of a `Stateful` object. */
  handle(context: Context): Promise<Response>;
}
