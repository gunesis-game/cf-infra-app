import type { Context } from '../contract/context.ts';
import type { StopContext } from '../contract/stop-context.ts';
import type { Identity } from '../contract/identity.ts';
import type { StateProducer } from '../contract/state-producer.ts';
import type { TestKnownContexts } from './test-known-contexts.ts';
import type { TestChannels } from './test-channels.ts';

/**
 * For testing only.
 * Sends what the app gives it to one channel, as the user of the test root and from the app's package.
 */
export class TestProducer implements StateProducer<string> {
  readonly #channel: string;
  readonly #senderApp: string;
  readonly #identity: Identity;
  readonly #channels: TestChannels;
  readonly #contexts: TestKnownContexts;

  constructor(channel: string, senderApp: string, identity: Identity, channels: TestChannels, contexts: TestKnownContexts) {
    this.#channel = channel;
    this.#senderApp = senderApp;
    this.#identity = identity;
    this.#channels = channels;
    this.#contexts = contexts;
  }

  async produce(context: Context | StopContext, state: string | Uint8Array): Promise<Response | undefined> {
    this.#contexts.state(context);
    if (typeof state !== 'string' && !(state instanceof Uint8Array)) throw new TypeError('the state is not text or bytes');
    // Never the sender of a message that this context belongs to: the user where this app runs.
    return this.#channels.send(this.#channel, state, this.#identity, this.#senderApp);
  }
}
