import type { Bootstrap } from '../contract/bootstrap.ts';
import type { Context } from '../contract/context.ts';
import type { Identity } from '../contract/identity.ts';
import type { Logger } from '../contract/logger.ts';
import type { StopContext } from '../contract/stop-context.ts';
import type { FoundChannel } from '../found-channel.ts';
import type { TestChannelSubscriber } from './test-channel-subscriber.ts';
import type { TestKnownContexts } from './test-known-contexts.ts';
import type { TestLoadedProject } from './test-loaded-project.ts';
import type { TestParts } from './test-parts.ts';

/**
 * For testing only.
 * One app of the test root: turns requests and messages into calls to its class, and stops its instances as planned.
 */
export class TestApp implements TestChannelSubscriber {
  readonly name: string;
  readonly path: string;
  readonly address: string;
  readonly #project: TestLoadedProject;
  readonly #create: () => Bootstrap;
  readonly #fresh: boolean;
  readonly #identity: Identity;
  readonly #contexts: TestKnownContexts;
  readonly #parts: TestParts;
  readonly #gracePeriod: number;
  readonly #ended: AbortController;
  /** Requests and messages that are being handled, each with the stop of its instance if that is a fresh one. */
  readonly #pending = new Set<Promise<unknown>>();
  #instance: Bootstrap | undefined;
  #stopped: Promise<void> | undefined;

  /** Aborts `ended` when the app has stopped, which ends the copies of files that it is making. */
  constructor(project: TestLoadedProject, address: string, create: () => Bootstrap, fresh: boolean, identity: Identity, contexts: TestKnownContexts, parts: TestParts, gracePeriod: number, ended: AbortController) {
    this.name = project.name;
    this.path = project.path;
    this.address = address;
    this.#project = project;
    this.#create = create;
    this.#fresh = fresh;
    this.#identity = identity;
    this.#contexts = contexts;
    this.#parts = parts;
    this.#gracePeriod = gracePeriod;
    this.#ended = ended;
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
    if (this.#stopped) return new Response(`${this.name} is stopping`, { status: 503 });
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
    if (this.#stopped) throw new Error(`${this.name} is stopping`);
    const logger = this.#parts.logger(this.name);
    const request = new Request(this.address, { method: 'POST' });
    try {
      return await this.#call({ request, identity: Object.freeze({ ...identity }), senderApp, logger }, state);
    } catch (error) {
      this.#fail(logger, error);
      throw error;
    }
  }

  /**
   * Stops the app as planned. It gets no new requests or messages, and the instance in use gets `beforeStop`. Waits for
   * that, for the requests and messages that are being handled, and for the stops of fresh instances, at most for the
   * grace period. Calling it again returns the same promise.
   */
  stop(): Promise<void> {
    this.#stopped ??= this.#stopAll();
    return this.#stopped;
  }

  async #stopAll(): Promise<void> {
    const stops = this.#instance === undefined ? [] : [this.#stop(this.#instance)];
    this.#instance = undefined;
    await this.#within(Promise.allSettled([...this.#pending, ...stops]), this.#gracePeriod);
    this.#ended.abort();
  }

  async #call(context: Context, state: string | Uint8Array | undefined): Promise<Response> {
    this.#contexts.add(context, state);
    // Created on the first request, so that a failing constructor is logged.
    const instance = this.#fresh ? this.#create() : (this.#instance ??= this.#create());
    const handled = Promise.resolve().then(() => instance.handle(context));
    // A fresh instance is replaced as planned once it has answered.
    const done = this.#fresh ? handled.then(() => this.#stop(instance), () => this.#stop(instance)) : handled.catch(() => undefined);
    this.#pending.add(done);
    void done.finally(() => this.#pending.delete(done));
    const response = await handled;
    if (!(response instanceof Response)) throw new TypeError('handle() did not return a Response');
    if (response.bodyUsed) throw new TypeError('the body of the Response was already read');
    return response;
  }

  /** Gives an instance that has `beforeStop` its stop context, and refuses that context when it settles or time is up. */
  async #stop(instance: Bootstrap): Promise<void> {
    if (typeof instance.beforeStop !== 'function') return;
    const logger = this.#parts.logger(this.name);
    const aborted = new AbortController();
    const context: StopContext = Object.freeze({ identity: Object.freeze({ ...this.#identity }), logger, gracePeriod: this.#gracePeriod, signal: aborted.signal });
    this.#contexts.add(context, undefined);
    const stopped = Promise.resolve().then(() => instance.beforeStop?.(context)).catch((error: unknown) => this.#fail(logger, error));
    if (!(await this.#within(stopped, this.#gracePeriod))) {
      aborted.abort(new Error(`the grace period of ${this.#gracePeriod} ms is over`));
      logger.warn.enqueue(new Error(`beforeStop() did not finish within the grace period of ${this.#gracePeriod} ms`));
    }
    this.#contexts.end(context);
  }

  /** Whether the promise settled before the time was up. The timer does not keep the process running. */
  async #within(promise: Promise<unknown>, milliseconds: number): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), milliseconds);
      timer.unref();
    });
    try {
      return await Promise.race([promise.then(() => true, () => true), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  #fail(logger: Logger, error: unknown): void {
    logger.error.enqueue(error instanceof Error ? error : new Error(String(error)));
  }
}
