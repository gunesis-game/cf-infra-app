import type { Identity } from './identity.ts';
import type { Logger } from './logger.ts';

/**
 * Everything that belongs to one request or message. What belongs to the app is passed to its constructor instead.
 * Later versions can add properties. That is not a breaking change, so an app must not depend on there being no others.
 */
export interface Context {
  /**
   * Its URL is the real one, including the path of the app. An app only gets requests below its path.
   * For a message on the app's channel, the root makes this request: a `POST` to the app's own address, without a
   * body. It says nothing about the message, so use a `StateConsumer` to get what was sent.
   */
  readonly request: Request;
  /** Who sent the request or the message. For a message, that can be someone else than the user of the place where the app runs. */
  readonly identity: Identity;
  /**
   * The name of the package of the app that sent the message, or undefined for an ordinary request. The root provides
   * this, and never takes it from the message.
   */
  readonly senderApp: string | undefined;
  readonly logger: Logger;
}
