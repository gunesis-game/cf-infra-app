import type { Context } from './context.ts';

/**
 * The entry point of an app, and the only interface that an app implements; the root provides the rest.
 * The root creates the app, and gives its constructor what it asks for: every interface of the app that extends
 * `Stateful`, each exactly once, and `Mount` if it wants that. The order is free, and it can take nothing else.
 *
 * One instance handles many requests, also at the same time, so keep nothing in fields that belongs to one request.
 * The root can replace the instance at any moment, and nothing in its fields is carried over. Only what is in its
 * `Stateful` objects is kept. An app without those is stateless, and the root may create several instances of it.
 */
export interface Bootstrap {
  /** Answers the request, or hands it over to the `handle` of a `Stateful` object. */
  handle(context: Context): Promise<Response>;
}
