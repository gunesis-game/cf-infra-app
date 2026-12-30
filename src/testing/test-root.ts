import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TestCheckedProject } from './test-checked-project.ts';
import type { TestHttpBridge } from './test-http-bridge.ts';
import type { TestLoadedProject } from './test-loaded-project.ts';
import type { TestApp } from './test-app.ts';
import type { TestChannels } from './test-channels.ts';
import type { TestFolders } from './test-folders.ts';
import type { TestParts } from './test-parts.ts';
import type { TestPrograms } from './test-programs.ts';
import type { TestRootSettings } from './test-root-settings.ts';
import type { TestProjectLoader } from './test-project-loader.ts';

/**
 * For testing only.
 * Runs configured projects from their working trees on localhost, under the rules of the real root, without
 * Cloudflare. It serves each app below its path, and connects their channels.
 */
export class TestRoot {
  readonly #settings: TestRootSettings;
  readonly #loader: TestProjectLoader;
  readonly #parts: TestParts;
  readonly #channels: TestChannels;
  readonly #folders: TestFolders;
  readonly #programs: TestPrograms;
  readonly #bridge: TestHttpBridge;
  readonly #server: Server;
  readonly #console: Console;
  /** Where a program that is not an app sends a message, followed by the name of the channel. */
  readonly #channelPath = '/.cf-infra/channels/';
  readonly #hostname = 'localhost';
  /** In the order of the projects. */
  #apps: TestApp[] = [];
  readonly #refused = new Map<TestApp, string>();
  #origin = '';
  #closed: Promise<void> | undefined;

  constructor(
    settings: TestRootSettings,
    loader: TestProjectLoader,
    parts: TestParts,
    channels: TestChannels,
    folders: TestFolders,
    programs: TestPrograms,
    bridge: TestHttpBridge,
    server: Server,
    console: Console,
  ) {
    this.#settings = settings;
    this.#loader = loader;
    this.#parts = parts;
    this.#channels = channels;
    this.#folders = folders;
    this.#programs = programs;
    this.#bridge = bridge;
    this.#server = server;
    this.#console = console;
  }

  /** The origin of the root, such as "http://localhost:8787". */
  get origin(): string {
    return this.#origin;
  }

  /** Throws an error, and serves nothing, if a project does not comply or two have the same path. */
  async start(): Promise<void> {
    const checked = this.#settings.projects.map((dir) => this.#loader.check(dir));
    for (const [index, project] of checked.entries()) {
      const same = checked.slice(0, index).find((other) => other.path === project.path || other.name === project.name);
      if (same) throw new Error(`cf-infra-app test root: ${project.dir} has the ${same.path === project.path ? `path ${project.path}` : `name ${project.name}`} of ${same.dir}`);
    }
    if (this.#settings.clear) for (const project of checked) this.#clear(project);
    try {
      // Before any code of the apps runs.
      await this.#programs.watch(checked);
      await this.#run(checked);
    } catch (error) {
      await this.#programs.stop();
      throw error;
    }
  }

  #clear({ name, wiring }: TestCheckedProject): void {
    this.#folders.clear(name);
    if (wiring.channel) for (const shared of wiring.sharedUserFiles) this.#folders.clearShared(wiring.channel.name, shared.name);
  }

  async #run(checked: TestCheckedProject[]): Promise<void> {
    const projects: TestLoadedProject[] = [];
    for (const project of checked) projects.push(await this.#loader.load(project));
    // Until the apps are there, every request gets a 404.
    this.#server.on('request', (incoming: IncomingMessage, outgoing: ServerResponse) => void this.#startTestRoot(incoming, outgoing));
    await new Promise<void>((resolve, reject) => {
      this.#server.once('error', reject);
      this.#server.listen(this.#settings.port, this.#hostname, () => resolve());
    });
    this.#origin = `http://${this.#hostname}:${(this.#server.address() as AddressInfo).port}`;
    // In the order of the projects, so that the first one that asks for a hub gets it.
    const apps = projects.map((project) => this.#parts.app(project, new URL(project.path, this.#origin).href));
    for (const app of apps) {
      const refused = app.hasChannel ? this.#channels.subscribe(app) : undefined;
      if (refused !== undefined) this.#refused.set(app, refused);
    }
    this.#apps = apps;
  }

  /** What runs where, for the developer. */
  report(): string[] {
    return this.#apps.map((app) => {
      const channel = app.hasChannel ? `, ${app.channel.kind} "${app.channel.name}"` : '';
      const refused = this.#refused.get(app);
      return `${app.name} at ${app.address}${channel}${refused === undefined ? '' : ` (refused by the channel: ${refused})`}`;
    }).concat(`messages from a program that is not an app: POST ${this.#origin}${this.#channelPath}<channel>`);
  }

  /** Sends a message as a program that is not an app, so senderApp is undefined. Returns undefined if nobody is subscribed. */
  async send(channel: string, state: string | Uint8Array): Promise<Response | undefined> {
    return this.#channels.send(channel, state, this.#settings.identity, undefined);
  }

  /**
   * Stops every app as planned: no new messages, a 503 for new requests, and `beforeStop` for the instances that have it.
   * Waits for that and for the requests that are being answered, at most the grace period, and then closes every
   * connection. Calling it again returns the same promise.
   */
  close(): Promise<void> {
    this.#closed ??= this.#close();
    return this.#closed;
  }

  async #close(): Promise<void> {
    for (const app of this.#apps) if (app.hasChannel && !this.#refused.has(app)) this.#channels.unsubscribe(app);
    await Promise.all(this.#apps.map((app) => app.stop()));
    this.#apps = [];
    await this.#programs.stop();
    if (!this.#server.listening) return;
    const closed = new Promise<void>((resolve) => this.#server.close(() => resolve()));
    this.#server.closeAllConnections();
    await closed;
  }

  async #startTestRoot(incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> {
    try {
      const request = this.#bridge.request(incoming, outgoing, this.#origin);
      await this.#bridge.respond(outgoing, await this.#answer(request), request.method);
    } catch (error) {
      this.#console.error('[cf-infra-app test root]', error);
      if (!outgoing.headersSent) outgoing.writeHead(500).end();
      else outgoing.destroy();
    }
  }

  async #answer(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith(this.#channelPath)) return this.#message(request, decodeURIComponent(pathname.slice(this.#channelPath.length)));
    // The longest path that the request is below wins.
    const app = this.#apps.filter((one) => pathname.startsWith(one.path)).sort((a, b) => b.path.length - a.path.length)[0];
    return app ? app.handle(request) : new Response(`No app has a path that ${pathname} is below`, { status: 404 });
  }

  /** Text, decoded as UTF-8, for a Content-Type of text/*, JSON or with a charset, and bytes for anything else. */
  async #message(request: Request, channel: string): Promise<Response> {
    if (request.method !== 'POST') return new Response('Send a message with POST', { status: 405, headers: { allow: 'POST' } });
    const text = /^text\/|^application\/(?:[\w.-]+\+)?json\b|;\s*charset=/i.test(request.headers.get('content-type') ?? '');
    const state = text ? await request.text() : new Uint8Array(await request.arrayBuffer());
    let answer: Response | undefined;
    try {
      answer = await this.send(channel, state);
    } catch (error) {
      return new Response(String((error as Error).message), { status: 502, headers: { 'cf-infra-delivery': 'no-answer' } });
    }
    if (answer === undefined) return new Response(`Nobody is subscribed to channel "${channel}"`, { status: 404, headers: { 'cf-infra-delivery': 'nobody' } });
    const headers = new Headers(answer.headers);
    headers.set('cf-infra-delivery', 'answered');
    return new Response(answer.body, { status: answer.status, statusText: answer.statusText, headers });
  }
}
