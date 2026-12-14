import type { Identity } from './identity.ts';
import type { Logger } from './logger.ts';

/**
 * Everything that belongs to one request. What belongs to the app is passed to its constructor instead.
 * Later versions can add properties. That is not a breaking change, so an app must not depend on there being no others.
 */
export interface Context {
  /**
   * Its URL is the real one, including the path of the app. An app only gets requests below its path, except for the
   * messages on its channel, if it is on one. The state keeper gets its requests for data that way, with the URL that
   * the app that sent them got, without its query if `Hydration` asks for all items.
   */
  readonly request: Request;
  /** Who sent the request. For a message on a channel, that can be someone else than the user of the place where the app runs. */
  readonly identity: Identity;
  readonly logger: Logger;
}
