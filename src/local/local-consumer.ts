import type { Context } from '../contract/context.ts';
import type { StopContext } from '../contract/stop-context.ts';
import type { StateConsumer } from '../contract/state-consumer.ts';
import type { KnownContexts } from './known-contexts.ts';

/** Gives an app what was sent with a message. */
export class LocalConsumer implements StateConsumer {
  readonly #contexts: KnownContexts;

  constructor(contexts: KnownContexts) {
    this.#contexts = contexts;
  }

  async consume(context: Context | StopContext): Promise<string | Uint8Array | undefined> {
    const state = this.#contexts.state(context);
    // A copy, so that the next time gives the same, whatever the app does with this one.
    return state instanceof Uint8Array ? new Uint8Array(state) : state;
  }
}
