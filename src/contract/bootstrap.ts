import type { Context } from './context.ts';

/**
 * The entry point of an app, and the only interface an app implements; the root provides the others.
 * The root creates the app without arguments. One instance handles many requests, also at the same time,
 * so keep nothing in fields that belongs to one request.
 * The root may create several instances of a stateless app, or drop one at any moment, so its fields cannot be relied on.
 * A stateful app has one instance, whose fields may hold what is shared between requests. They are lost when it restarts.
 * Whatever must survive that belongs in storage.
 */
export interface Bootstrap {
  handle(context: Context): Promise<Response>;
}
