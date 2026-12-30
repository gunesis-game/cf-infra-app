import type { Identity } from '../contract/identity.ts';
import type { TestChannelSubscriber } from './test-channel-subscriber.ts';

/**
 * For testing only.
 * The channels between the apps of the test root, with the rules of the real root for delivery.
 */
export class TestChannels {
  readonly #subscribers = new Map<string, TestChannelSubscriber[]>();

  /** Returns why the app is refused, or undefined if it is subscribed now. */
  subscribe(subscriber: TestChannelSubscriber): string | undefined {
    const { kind, name } = subscriber.channel;
    const current = this.#subscribers.get(name) ?? [];
    const other = current.find((one) => one.channel.kind !== kind);
    if (other) return `channel "${name}" is a ${other.channel.kind} as long as ${other.name} is subscribed to it`;
    if (kind === 'hub' && current.length > 0) return `hub "${name}" already has a subscriber, ${current[0].name}`;
    this.#subscribers.set(name, [...current, subscriber]);
    return undefined;
  }

  unsubscribe(subscriber: TestChannelSubscriber): void {
    const { name } = subscriber.channel;
    const rest = (this.#subscribers.get(name) ?? []).filter((one) => one !== subscriber);
    if (rest.length > 0) this.#subscribers.set(name, rest);
    else this.#subscribers.delete(name);
  }

  /** Returns the answer, or undefined if nobody is subscribed. Throws an error if there are subscribers but no answer. */
  async send(name: string, state: string | Uint8Array, identity: Identity, senderApp: string | undefined): Promise<Response | undefined> {
    const subscribers = this.#subscribers.get(name) ?? [];
    if (subscribers.length === 0) return undefined;
    // Each one gets its own copy, as if it had come over the network.
    const answers = subscribers.map((one) => one.deliver(typeof state === 'string' ? state : new Uint8Array(state), identity, senderApp));
    let first: Response;
    try {
      first = await Promise.any(answers);
    } catch (error) {
      throw new Error(`no subscriber of channel "${name}" answered`, { cause: error });
    }
    // The first answer of a group wins; the others are dropped.
    for (const answer of answers) answer.then((later) => later === first || void later.body?.cancel().catch(() => {}), () => {});
    return first;
  }
}
