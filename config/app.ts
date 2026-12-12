export interface Bootstrap {
  init(): Record<Identity, KeyValueStore, Logger>; 
  start(identity: Identity, kv:KeyValueStore, logger:Logger);
}
