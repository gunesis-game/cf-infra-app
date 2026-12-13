import type { Identity } from './identity.ts';
import type { KeyValueStore } from './key-value-store.ts';
import type { Logger } from './logger.ts';

/**
 * The entry point of an app, and the only interface an app implements; the root provides the others.
 * The root creates the app without arguments. One instance handles many requests, also at the same time,
 * and the root may create several instances or drop one at any moment. So keep nothing in fields that
 * belongs to one request or must not be lost.
 */
export interface Bootstrap {
  handle(identity: Identity, kv: KeyValueStore, logger: Logger, request: Request): Promise<Response>;
}
