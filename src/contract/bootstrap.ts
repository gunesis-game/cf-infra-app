import type { Context } from './context.ts';

/**
 * The entry point of an app. The app implements this and, if it keeps data, `Stateful`; the root provides the rest.
 * The root creates the app, and gives its constructor what it asks for: every class of the app that implements
 * `Stateful`, each exactly once, and `Mount` if it wants that. The order is free, and it can take nothing else.
 *
 * One instance handles many requests, also at the same time, so keep nothing in fields that belongs to one request.
 * An app without `Stateful` classes is stateless: the root may create several instances, or drop one at any moment.
 * An app with them is stateful: it has one instance at a time, which every request reaches. The root can replace it,
 * and then only the data in its `Stateful` classes is carried over.
 */
export interface Bootstrap {
  handle(context: Context): Promise<Response>;
}
