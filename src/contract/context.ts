import type { Identity } from './identity.ts';
import type { KeyValueStore } from './key-value-store.ts';
import type { Logger } from './logger.ts';

/**
 * Everything the root gives an app to handle one request.
 * Later versions can add properties. That is not a breaking change, so an app must not depend on there being no others.
 */
export interface Context {
  readonly request: Request;
  readonly identity: Identity;
  readonly kv: KeyValueStore;
  readonly logger: Logger;
}
