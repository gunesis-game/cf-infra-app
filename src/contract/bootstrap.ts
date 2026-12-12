import type { Identity } from './identity.ts';
import type { KeyValueStore } from './key-value-store.ts';
import type { Logger } from './logger.ts';

export interface Bootstrap {
  handle(identity: Identity, kv: KeyValueStore, logger: Logger, request: Request): Promise<Response>;
}
