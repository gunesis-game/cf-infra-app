import type { Bootstrap } from '../contract/bootstrap.ts';
import type { Context } from '../contract/context.ts';
import type { Identity } from '../contract/identity.ts';
import type { Logger } from '../contract/logger.ts';
import type { FoundChannel } from '../found-channel.ts';
import type { ChannelSubscriber } from './channel-subscriber.ts';
import type { KnownContexts } from './known-contexts.ts';
import type { LoadedProject } from './loaded-project.ts';
import type { LocalParts } from './local-parts.ts';

/** One app of the local root: turns requests and messages into calls to its class. */
export class LocalApp implements ChannelSubscriber {
  readonly name: string;
  readonly path: string;
  readonly address: string;
  readonly #project: LoadedProject;
  readonly #create: () => Bootstrap;
  readonly #fresh: boolean;
  readonly #identity: Identity;
  readonly #contexts: KnownContexts;
  readonly #parts: LocalParts;
  #instance: Bootstrap | undefined;

  constructor(project: LoadedProject, address: string, create: () => Bootstrap, fresh: boolean, identity: Identity, contexts: KnownContexts, parts: LocalParts) {
    this.name = project.name;
    this.path = project.path;
    this.address = address;
    this.#project = project;
    this.#create = create;
    this.#fresh = fresh;
    this.#identity = identity;
    this.#contexts = contexts;
    this.#parts = parts;
  }

  /** Only there if the app is on a channel. */
  get channel(): FoundChannel {
    const { channel } = this.#project.wiring;
    if (channel === undefined) throw new Error(`${this.name} is on no channel`);
    return channel;
  }

  get hasChannel(): boolean {
    return this.#project.wiring.channel !== undefined;
  }

  /** Answers an ordinary request below the app's path. An error becomes a 500, as on the real root. */
  async handle(request: Request): Promise<Response> {
    const logger = this.#parts.logger(this.name);
    try {
      return await this.#call({ request, identity: Object.freeze({ ...this.#identity }), senderApp: undefined, logger }, undefined);
    } catch (error) {
      this.#fail(logger, error);
      return new Response('Internal Server Error', { status: 500 });
    }
  }

  /** An error is no answer to a message, and another subscriber can have one. */
  async deliver(state: string | Uint8Array, identity: Identity, senderApp: string | undefined): Promise<Response> {
    const logger = this.#parts.logger(this.name);
    const request = new Request(this.address, { method: 'POST' });
    try {
      return await this.#call({ request, identity: Object.freeze({ ...identity }), senderApp, logger }, state);
    } catch (error) {
      this.#fail(logger, error);
      throw error;
    }
  }

  async #call(context: Context, state: string | Uint8Array | undefined): Promise<Response> {
    this.#contexts.add(context, state);
    // Created on the first request, so that a failing constructor is logged.
    const instance = this.#fresh ? this.#create() : (this.#instance ??= this.#create());
    const response = await instance.handle(context);
    if (!(response instanceof Response)) throw new TypeError('handle() did not return a Response');
    if (response.bodyUsed) throw new TypeError('the body of the Response was already read');
    return response;
  }

  #fail(logger: Logger, error: unknown): void {
    logger.error.enqueue(error instanceof Error ? error : new Error(String(error)));
  }
}
