import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { serve } from '../pnpmfile.ts';
import { ConsoleLogger } from '../src/local/console-logger.ts';
import { LocalArguments } from '../src/local/local-arguments.ts';
import { LocalMount } from '../src/local/local-mount.ts';
import type { LocalRootSettings } from '../src/local/local-root-settings.ts';
import { MemoryQueue } from '../src/local/memory-queue.ts';
import { Fixtures } from './fixtures.ts';

const contract = `import type { Bootstrap } from '../config/bootstrap.ts';
import type { Folder } from '../config/folder.ts';
import type { GroupChannel } from '../config/group-channel.ts';
import type { HubChannel } from '../config/hub-channel.ts';
import type { Mount } from '../config/mount.ts';
import type { StateConsumer } from '../config/state-consumer.ts';
import type { StateProducer } from '../config/state-producer.ts';
`;

/** Sends to "chat", and shows what the root gave it. */
const sender = `${contract}import type { Chat } from './chat.ts';
export class Sender implements Bootstrap {
  #mount; #chat; #count = 0;
  constructor(mount: Mount, chat: Chat) { this.#mount = mount; this.#chat = chat; }
  async handle(context) {
    const url = new URL(context.request.url);
    const action = url.pathname.slice(this.#mount.pathUrl.pathname.length);
    if (action === 'send') {
      const answer = await this.#chat.produce(context, url.searchParams.get('text') ?? '');
      return answer ?? new Response('nobody', { status: 503 });
    }
    if (action === 'copy') return this.#chat.produce({ ...context }, 'x').then(() => new Response('sent'), (error) => new Response(error.message, { status: 400 }));
    if (action === 'count') return new Response(String(++this.#count));
    if (action === 'fail') throw new Error('it failed');
    if (action === 'log') { context.logger.warn.enqueue(new Error('careful')); return new Response('logged'); }
    return Response.json({ url: context.request.url, pathUrl: this.#mount.pathUrl.href, identity: context.identity, senderApp: context.senderApp ?? null });
  }
}
`;

/** Answers messages with what it got, and keeps a file in its folder. */
const listener = (implemented: string): string => `${contract}import type { Data } from './data.ts';
import type { Incoming } from './incoming.ts';
export class Listener implements ${implemented} {
  #incoming; #data; #count = 0;
  constructor(incoming: Incoming, data: Data) { this.#incoming = incoming; this.#data = data; }
  async handle(context) {
    const state = await this.#incoming.consume(context);
    const { readFile, writeFile } = await import('node:fs/promises');
    const file = this.#data.path + '/note.txt';
    if (state === undefined) {
      const url = new URL(context.request.url);
      if (url.pathname.endsWith('/count')) return new Response(String(++this.#count));
      if (url.searchParams.has('write')) await writeFile(file, url.searchParams.get('write'));
      return new Response(await readFile(file, 'utf8').catch(() => 'nothing'));
    }
    if (state === 'fail') throw new Error('no answer');
    const again = await this.#incoming.consume(context);
    return Response.json({
      state: typeof state === 'string' ? state : [...state],
      same: typeof state === 'string' ? again === state : again !== state && again.join() === state.join(),
      identity: context.identity,
      senderApp: context.senderApp ?? null,
      method: context.request.method,
      url: context.request.url,
      body: await context.request.text(),
    });
  }
}
`;

const interfaces = {
  'chat.ts': `${contract}export interface Chat extends StateProducer<'chat'> {}\n`,
  'incoming.ts': `${contract}export interface Incoming extends StateConsumer {}\n`,
  'data.ts': `${contract}export interface Data extends Folder {}\n`,
  'journal.ts': "import type { UserFiles } from '../config/user-files.ts';\nexport interface Journal extends UserFiles {}\n",
};

/** Does with the files of the user what the query says, and answers with the result or the error. */
const writer = `${contract}import type { Journal } from './journal.ts';
export class Writer implements Bootstrap {
  #journal;
  constructor(journal: Journal) { this.#journal = journal; }
  async handle(context) {
    const url = new URL(context.request.url);
    const name = url.searchParams.get('name');
    const action = url.pathname.split('/').pop();
    try {
      if (action === 'write') await this.#journal.write(context, name, url.searchParams.has('size') ? 'x'.repeat(Number(url.searchParams.get('size'))) : url.searchParams.get('text'));
      if (action === 'lone') await this.#journal.write(context, name, '\\uD800');
      if (action === 'remove') await this.#journal.remove(context, name);
      if (action === 'copy') await this.#journal.read({ ...context }, name);
      if (action === 'read') return Response.json({ text: (await this.#journal.read(context, name)) ?? null });
      return Response.json({ names: await this.#journal.list(context) });
    } catch (error) {
      return Response.json({ error: error.constructor.name, reason: error.reason ?? null, message: error.message }, { status: 400 });
    }
  }
}
`;

const identity = { user: 'u1', email: 'u1@example.test' };

class Projects {
  readonly #t: TestContext;
  readonly fixtures: Fixtures;
  readonly dataDir: string;

  constructor(t: TestContext) {
    this.#t = t;
    this.fixtures = new Fixtures(t);
    this.dataDir = this.fixtures.temporaryDir();
  }

  async project(name: string, path: string, entry: string): Promise<string> {
    const dir = this.fixtures.project({ name, cfInfra: { pathUrl: `https://app.invalid${path}` } }, entry);
    // Only what the app takes, because it must take every one.
    for (const [file, text] of Object.entries(interfaces)) if (entry.includes(`'./${file}'`)) writeFileSync(join(dir, 'src', file), text);
    await this.fixtures.configure(dir);
    return dir;
  }

  async serve(projects: string[], settings: Partial<LocalRootSettings> = {}): Promise<Awaited<ReturnType<typeof serve>>> {
    const root = await serve({ projects, port: 0, identity, dataDir: this.dataDir, clear: false, freshInstances: false, ...settings });
    this.#t.after(() => root.close());
    return root;
  }
}

const text = async (root: { origin: string }, path: string, init?: RequestInit): Promise<string> => (await fetch(`${root.origin}${path}`, init)).text();

test('answers requests on localhost, below the path of each app', async (t) => {
  const projects = new Projects(t);
  const root = await projects.serve([await projects.project('sender', '/a/', sender), await projects.project('deeper', '/a/b/', sender)]);
  assert.match(root.origin, /^http:\/\/localhost:\d+$/);
  const info = await (await fetch(`${root.origin}/a/x?y=1`)).json();
  assert.deepEqual(info, { url: `${root.origin}/a/x?y=1`, pathUrl: `${root.origin}/a/`, identity, senderApp: null });
  assert.equal((await (await fetch(`${root.origin}/a/b/`)).json()).pathUrl, `${root.origin}/a/b/`);
  assert.equal((await fetch(`${root.origin}/other/`)).status, 404);
  assert.equal((await fetch(`${root.origin}/a/fail`)).status, 500);
  assert.deepEqual(root.report().slice(0, 2), [`sender at ${root.origin}/a/`, `deeper at ${root.origin}/a/b/`]);
});

test('refuses a project that check() has problems with, or the path of another', async (t) => {
  const projects = new Projects(t);
  const unconfigured = projects.fixtures.project();
  await assert.rejects(projects.serve([unconfigured]), /is refused:\n- /);
  const one = await projects.project('one', '/same/', sender);
  const two = await projects.project('two', '/same/', sender);
  await assert.rejects(projects.serve([one, two]), /has the path \/same\//);
});

test('keeps the folders between restarts, until they are cleared', async (t) => {
  const projects = new Projects(t);
  const dir = await projects.project('@scope/keeper', '/', listener("HubChannel<'chat'>"));
  const first = await projects.serve([dir]);
  assert.equal(await text(first, '/?write=kept'), 'kept');
  await first.close();
  assert.ok(existsSync(join(projects.dataDir, '@scope', 'keeper', 'Data', 'note.txt')));
  assert.equal(await text(await projects.serve([dir]), '/'), 'kept');
  assert.equal(await text(await projects.serve([dir], { clear: true }), '/'), 'nothing');
});

test('keeps text files of the user, under the rules of the contract', async (t) => {
  const projects = new Projects(t);
  const root = await projects.serve([await projects.project('@scope/writer', '/', writer)]);
  const json = async (path: string): Promise<any> => JSON.parse(await text(root, path));
  assert.deepEqual(await json('/list'), { names: [] });
  assert.deepEqual(await json('/read?name=con'), { text: null });
  const note = '# Notes\r\né\u{1F600}\n';
  await json(`/write?name=meeting-notes.md&text=${encodeURIComponent(note)}`);
  await json('/write?name=con&text=reserved');
  await json('/write?name=2026-12-17&text=');
  assert.deepEqual(await json('/read?name=meeting-notes.md'), { text: note });
  assert.deepEqual(await json('/read?name=2026-12-17'), { text: '' });
  // The last write wins.
  await json('/write?name=con&text=again');
  assert.deepEqual(await json('/read?name=con'), { text: 'again' });
  assert.deepEqual(new Set((await json('/list')).names), new Set(['meeting-notes.md', 'con', '2026-12-17']));
  await json('/remove?name=con');
  await json('/remove?name=con');
  assert.deepEqual(new Set((await json('/list')).names), new Set(['meeting-notes.md', '2026-12-17']));
  for (const name of ['Notes', 'a--b', '-a', 'a.', 'a.b.c', 'a/b', '..', 'a_b', 'a.MD', 'x'.repeat(33), '']) {
    assert.match((await json(`/read?name=${encodeURIComponent(name)}`)).message, /is not the name of a file/, name);
  }
  assert.equal((await json(`/write?name=${'x'.repeat(29)}.md&text=ok`)).names.length, 3);
  assert.deepEqual((await json('/write?name=big&size=10000001')).error, 'RangeError');
  assert.equal((await json('/write?name=big&size=10000000')).names.length, 4);
  assert.match((await json('/lone?name=lone')).message, /not well-formed/);
  assert.match((await json('/copy?name=con')).message, /pass the same context/);
});

test('the files of the user are the same for every place of that user, and other users have their own', async (t) => {
  const projects = new Projects(t);
  const dir = await projects.project('writer', '/', writer);
  const first = await projects.serve([dir]);
  await text(first, '/write?name=a.txt&text=mine');
  await first.close();
  const json = async (root: { origin: string }, path: string): Promise<any> => JSON.parse(await text(root, path));
  // Another user, as the identity of a message never is.
  const other = await projects.serve([dir], { identity: { user: 'U1', email: 'u1@example.test' } });
  assert.deepEqual(await json(other, '/list'), { names: [] });
  await other.close();
  assert.deepEqual(await json(await projects.serve([dir]), '/read?name=a.txt'), { text: 'mine' });
  assert.deepEqual(await json(await projects.serve([dir], { clear: true }), '/list'), { names: [] });
});

test('tells the app that the files of the user are not available, and nothing more', async (t) => {
  const projects = new Projects(t);
  const dir = await projects.project('writer', '/', writer);
  // The cause goes to the console, for the developer.
  const logged = t.mock.method(console, 'error', () => undefined);
  // A file where the folder of the interface would be.
  const user = join(projects.dataDir, '.user-files', createHash('sha256').update(identity.user).digest('hex'), 'writer');
  mkdirSync(user, { recursive: true });
  writeFileSync(join(user, 'Journal'), '');
  const broken = await projects.serve([dir]);
  const answer = JSON.parse(await text(broken, '/write?name=a&text=x'));
  assert.deepEqual(answer, { error: 'LocalUserFilesError', reason: 'unavailable', message: 'the files of the user are not available now; try again later' });
  assert.equal(JSON.parse(await text(broken, '/list')).reason, 'unavailable');
  assert.equal(logged.mock.callCount(), 2);
  // A wrong name is not that error.
  assert.deepEqual(JSON.parse(await text(broken, '/read?name=A')).reason, null);
});

test('delivers messages on a hub, as the user where the sending app runs, and refuses a second subscriber', async (t) => {
  const projects = new Projects(t);
  const send = await projects.project('sender', '/send/', sender);
  const hub = await projects.project('hub', '/hub/', listener("HubChannel<'chat'>"));
  const second = await projects.project('second', '/second/', listener("HubChannel<'chat'>"));
  const group = await projects.project('group', '/group/', listener("GroupChannel<'chat'>"));
  const root = await projects.serve([send, hub, second, group]);
  const answer = JSON.parse(await text(root, '/send/send?text=hello'));
  assert.deepEqual(answer, {
    state: 'hello',
    same: true,
    identity,
    senderApp: 'sender',
    method: 'POST',
    url: `${root.origin}/hub/`,
    body: '',
  });
  assert.match(root.report()[2], /second at .*, hub "chat" \(refused by the channel: hub "chat" already has a subscriber, hub\)/);
  assert.match(root.report()[3], /group at .*, group "chat" \(refused by the channel: channel "chat" is a hub as long as hub is subscribed to it\)/);
  // A refused app still answers its own pages.
  assert.equal(await text(root, '/second/'), 'nothing');
});

test('gives a message to every subscriber of a group, and returns the first answer', async (t) => {
  const projects = new Projects(t);
  const root = await projects.serve([
    await projects.project('one', '/one/', listener("GroupChannel<'chat'>")),
    await projects.project('two', '/two/', listener("GroupChannel<'chat'>")),
  ]);
  const answer = await root.send('chat', new Uint8Array([1, 2]));
  assert.ok(answer);
  assert.deepEqual({ ...(await answer.json()), url: undefined }, {
    url: undefined, state: [1, 2], same: true, identity, senderApp: null, method: 'POST', body: '',
  });
  // An error is no answer, from either of them.
  assert.equal((await root.send('chat', 'fail').catch((error) => error))?.message, 'no subscriber of channel "chat" answered');
});

test('a program that is not an app sends over HTTP, and is told when nobody is subscribed', async (t) => {
  const projects = new Projects(t);
  const root = await projects.serve([await projects.project('hub', '/', listener("HubChannel<'chat'>"))]);
  const answer = await fetch(`${root.origin}/.cf-infra/channels/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'hi' });
  assert.equal(answer.headers.get('cf-infra-delivery'), 'answered');
  assert.deepEqual(Object.entries(await answer.json()).filter(([key]) => ['state', 'senderApp'].includes(key)), [['state', 'hi'], ['senderApp', null]]);
  const bytes = await (await fetch(`${root.origin}/.cf-infra/channels/chat`, { method: 'POST', body: new Uint8Array([7]) })).json();
  assert.deepEqual(bytes.state, [7]);
  const nobody = await fetch(`${root.origin}/.cf-infra/channels/other`, { method: 'POST', body: 'x' });
  assert.deepEqual([nobody.status, nobody.headers.get('cf-infra-delivery')], [404, 'nobody']);
  const broken = await fetch(`${root.origin}/.cf-infra/channels/chat`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'fail' });
  assert.deepEqual([broken.status, broken.headers.get('cf-infra-delivery')], [502, 'no-answer']);
  assert.equal(await root.send('other', 'x'), undefined);
});

test('produce returns undefined when nobody is subscribed, and throws for a context the root did not make', async (t) => {
  const projects = new Projects(t);
  const root = await projects.serve([await projects.project('sender', '/', sender)]);
  const nobody = await fetch(`${root.origin}/send?text=x`);
  assert.deepEqual([nobody.status, await nobody.text()], [503, 'nobody']);
  assert.match(await text(root, '/copy'), /pass the same context/);
});

test('can create a new instance for every request, except for an app with folders', async (t) => {
  const projects = new Projects(t);
  const dirs = [await projects.project('sender', '/send/', sender), await projects.project('hub', '/hub/', listener("HubChannel<'chat'>"))];
  const kept = await projects.serve(dirs);
  assert.deepEqual([await text(kept, '/send/count'), await text(kept, '/send/count')], ['1', '2']);
  await kept.close();
  const fresh = await projects.serve(dirs, { freshInstances: true });
  assert.deepEqual([await text(fresh, '/send/count'), await text(fresh, '/send/count')], ['1', '1']);
  assert.deepEqual([await text(fresh, '/hub/count'), await text(fresh, '/hub/count')], ['1', '2']);
});

test('the mount cannot be changed, and gives a new URL each time', () => {
  const mount = new LocalMount('http://localhost:1/a/') as unknown as Record<string, unknown>;
  assert.notEqual(mount.pathUrl, mount.pathUrl);
  assert.throws(() => { mount.pathUrl = new URL('http://x/'); }, TypeError);
  assert.throws(() => { mount.other = 1; }, TypeError);
  assert.throws(() => delete mount.pathUrl, TypeError);
  assert.throws(() => Object.defineProperty(mount, 'pathUrl', { value: 1 }), TypeError);
});

test('the logger writes info, warnings and errors to the console', () => {
  const written: unknown[][] = [];
  const console = { info: (...args: unknown[]) => written.push(['info', ...args]), warn: (...args: unknown[]) => written.push(['warn', ...args]), error: (...args: unknown[]) => written.push(['error', ...args]) } as unknown as Console;
  const logger = new ConsoleLogger('demo', new MemoryQueue('info', 2), new MemoryQueue('warn', 2), new MemoryQueue('error', 2), console, 1000);
  assert.equal(logger.info.enqueue(new Error('a')), true);
  logger.warn.enqueue(new Error('b'));
  logger.error.enqueue(new Error('c'));
  assert.deepEqual(written.map(([level, name, message]) => [level, name, String(message).split('\n')[0]]), [['info', '[demo]', 'Error: a'], ['warn', '[demo]', 'Error: b'], ['error', '[demo]', 'Error: c']]);
  assert.equal(logger.info.dequeue()?.message, 'a');
  logger.info.enqueue(new Error('d'));
  assert.equal(logger.info.enqueue(new Error('e')), false);
});

test('reads its settings from the command line', () => {
  const defaults = { projects: ['/here'], port: 8787, identity: { user: 'a', email: 'a@b' }, dataDir: '/data', clear: false, freshInstances: false };
  const local = new LocalArguments(defaults);
  assert.deepEqual(local.read([]), defaults);
  const read = local.read(['one', 'two', '--port', '0', '--user', 'u', '--email', 'e@x', '--data', 'd', '--clear', '--fresh']);
  assert.deepEqual([read.projects.length, read.port, read.identity, read.clear, read.freshInstances], [2, 0, { user: 'u', email: 'e@x' }, true, true]);
  assert.throws(() => local.read(['--port', 'x']), /not a port/);
  assert.throws(() => local.read(['--other']), /Unknown option/);
});
