import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { serve } from '../pnpmfile.ts';
import type { StopContext } from '../src/contract/stop-context.ts';
import { FileCopier } from '../src/local/file-copier.ts';
import { FolderPaths } from '../src/local/folder-paths.ts';
import { KnownContexts } from '../src/local/known-contexts.ts';
import { LocalFileShare } from '../src/local/local-file-share.ts';
import { LocalOffers } from '../src/local/local-offers.ts';
import { Fixtures } from './fixtures.ts';

const identity = { user: 'u1', email: 'u1@example.test' };

/** Two apps of one root, each with a folder and a file share, and what the test needs to stop them. */
class Pair {
  readonly context = { identity } as unknown as StopContext;
  readonly contexts = new KnownContexts();
  readonly offers = new LocalOffers();
  readonly stops = { from: new AbortController(), to: new AbortController() };
  readonly dir: string;
  readonly from: LocalFileShare;
  readonly to: LocalFileShare;

  constructor(t: TestContext, copier: FileCopier = new FileCopier(4, 50)) {
    this.dir = new Fixtures(t).temporaryDir();
    for (const name of ['from', 'to', 'incoming', 'outside']) mkdirSync(join(this.dir, name));
    this.contexts.add(this.context, undefined);
    const quiet = { error: () => undefined } as unknown as Console;
    this.from = new LocalFileShare(new FolderPaths([this.path('from')]), this.path('incoming'), this.offers, copier, this.contexts, this.stops.from.signal, quiet);
    this.to = new LocalFileShare(new FolderPaths([this.path('to')]), this.path('incoming'), this.offers, copier, this.contexts, this.stops.to.signal, quiet);
  }

  path(...names: string[]): string {
    return join(this.dir, ...names);
  }

  async offer(content: string | Uint8Array): Promise<string> {
    writeFileSync(this.path('from', 'a.bin'), content);
    return this.from.offer(this.context, this.path('from', 'a.bin'));
  }

  fetch(offer: string, maxBytes = 1000): Promise<void> {
    return this.to.fetch(this.context, offer, this.path('to', 'b.bin'), maxBytes);
  }

  /** What was there stays, and nothing else is left. */
  assertUntouched(): void {
    assert.equal(readFileSync(this.path('to', 'b.bin'), 'utf8'), 'old');
    assert.deepEqual([readdirSync(this.path('to')), readdirSync(this.path('incoming'))], [['b.bin'], []]);
  }
}

test('copies any file, any number of times, over the one that was there', async (t) => {
  const pair = new Pair(t);
  const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
  const offer = await pair.offer(bytes);
  writeFileSync(pair.path('to', 'b.bin'), 'old');
  await pair.fetch(offer, 256);
  await pair.fetch(offer, 256);
  assert.deepEqual(new Uint8Array(readFileSync(pair.path('to', 'b.bin'))), bytes);
  // The file as it is when it is fetched.
  writeFileSync(pair.path('from', 'a.bin'), '');
  await pair.fetch(offer, 0);
  assert.equal(readFileSync(pair.path('to', 'b.bin')).length, 0);
  assert.deepEqual(readdirSync(pair.path('incoming')), []);
  assert.notEqual(await pair.offer('x'), offer);
});

test('an offer ends when its app withdraws it or stops, and nobody else can end it', async (t) => {
  const pair = new Pair(t);
  const offer = await pair.offer('new');
  writeFileSync(pair.path('to', 'b.bin'), 'old');
  await pair.to.withdraw(pair.context, offer);
  await pair.fetch(offer);
  writeFileSync(pair.path('to', 'b.bin'), 'old');
  await pair.from.withdraw(pair.context, offer);
  await pair.from.withdraw(pair.context, offer);
  await assert.rejects(pair.fetch(offer), { name: 'FileShareError', reason: 'gone' });
  await assert.rejects(pair.fetch('made up'), { reason: 'gone' });
  const again = await pair.offer('new');
  pair.stops.from.abort();
  await assert.rejects(pair.fetch(again), { reason: 'gone' });
  await assert.rejects(pair.offer('new'), /has stopped/);
  pair.assertUntouched();
});

test('says why a file cannot be fetched, and leaves nothing behind', async (t) => {
  const pair = new Pair(t);
  const offer = await pair.offer('12345');
  writeFileSync(pair.path('to', 'b.bin'), 'old');
  await assert.rejects(pair.fetch(offer, 4), { reason: 'too-large' });
  rmSync(pair.path('from', 'a.bin'));
  await assert.rejects(pair.fetch(offer), { reason: 'gone' });
  mkdirSync(pair.path('from', 'a.bin'));
  await assert.rejects(pair.fetch(offer), (error: Error & { reason?: string }) => error.reason === 'unavailable' && !error.message.includes(pair.dir));
  pair.assertUntouched();
});

for (const code of ['ENOSPC', 'EDQUOT']) {
  test(`${code} means that the place is full`, async (t) => {
    const full = { copy: async () => { throw Object.assign(new Error('no space'), { code }); } } as unknown as FileCopier;
    const pair = new Pair(t, full);
    await assert.rejects(pair.fetch(await pair.offer('x')), { reason: 'full' });
  });
}

/** Does something once, after the first part of a file was read. */
const during = async (t: TestContext, action: () => void): Promise<void> => {
  const handle = await open(import.meta.filename, 'r');
  const prototype = Object.getPrototypeOf(handle) as FileHandle;
  await handle.close();
  const read = prototype.read;
  let done = false;
  t.mock.method(prototype, 'read', async function (this: FileHandle, ...args: unknown[]) {
    const result = await Reflect.apply(read, this, args);
    if (!done) action();
    done = true;
    return result;
  });
};

for (const [name, reason, change] of [
  ['grows', 'unavailable', (pair) => appendFileSync(pair.path('from', 'a.bin'), 'more')],
  ['gets shorter', 'unavailable', (pair) => writeFileSync(pair.path('from', 'a.bin'), '1')],
  ['gets other content of the same size', 'unavailable', (pair) => writeFileSync(pair.path('from', 'a.bin'), 'abcdefghij')],
  ['is replaced', 'unavailable', (pair) => { writeFileSync(pair.path('from', 'c.bin'), '1234567890'); renameSync(pair.path('from', 'c.bin'), pair.path('from', 'a.bin')); }],
  ['is no longer offered', 'gone', (pair) => pair.stops.from.abort()],
  ['is fetched by an app that stops', 'unavailable', (pair) => pair.stops.to.abort()],
] as [string, string, (pair: Pair) => void][]) {
  test(`a copy fails when the file ${name}`, async (t) => {
    const pair = new Pair(t);
    const offer = await pair.offer('1234567890');
    writeFileSync(pair.path('to', 'b.bin'), 'old');
    await during(t, () => change(pair));
    await assert.rejects(pair.fetch(offer), { reason });
    pair.assertUntouched();
  });
}

test('refuses paths outside the folders of the app, also through a link, without a reason', async (t) => {
  const pair = new Pair(t);
  const offer = await pair.offer('new');
  writeFileSync(pair.path('outside', 'a.bin'), 'secret');
  // A junction, because a link to a file needs a special permission on Windows.
  for (const name of ['from', 'to']) symlinkSync(pair.path('outside'), pair.path(name, 'link'), 'junction');
  const refused = (expected: RegExp) => (error: Error & { reason?: string }) => expected.test(error.message) && error.reason === undefined;
  const outside = /is not in a folder of the app/;
  for (const [path, expected] of [
    [pair.path('outside', 'a.bin'), outside],
    [pair.path('from', 'link', 'a.bin'), outside],
    [`${pair.path('from')}/../outside/a.bin`, outside],
    ['a.bin', /is not a full path/],
    [undefined as unknown as string, /is not a full path/],
    [pair.path('from', 'none'), /there is no file/],
  ] as [string, RegExp][]) await assert.rejects(pair.from.offer(pair.context, path), refused(expected), String(path));
  mkdirSync(pair.path('to', 'folder'));
  for (const [path, expected] of [
    [pair.path('outside', 'b.bin'), outside],
    [pair.path('to', 'link', 'b.bin'), outside],
    [pair.path('to'), outside],
    [pair.path('from', 'b.bin'), outside],
    ['b.bin', /is not a full path/],
    [pair.path('to', 'none', 'b.bin'), /does not exist/],
    [pair.path('to', 'folder'), /is not a file/],
    [pair.path('to', 'link'), /is not a file/],
  ] as [string, RegExp][]) await assert.rejects(pair.to.fetch(pair.context, offer, path, 100), refused(expected), path);
  assert.deepEqual(readdirSync(pair.path('outside')), ['a.bin']);
});

test('a link that changes after the offer does not lead outside', async (t) => {
  const pair = new Pair(t);
  mkdirSync(pair.path('from', 'sub'));
  writeFileSync(pair.path('from', 'sub', 'a.bin'), 'mine');
  writeFileSync(pair.path('outside', 'a.bin'), 'secret');
  const offer = await pair.from.offer(pair.context, pair.path('from', 'sub', 'a.bin'));
  rmSync(pair.path('from', 'sub'), { recursive: true });
  symlinkSync(pair.path('outside'), pair.path('from', 'sub'), 'junction');
  await assert.rejects(pair.fetch(offer), { reason: 'unavailable' });
  assert.equal(existsSync(pair.path('to', 'b.bin')), false);
});

test('refuses a wrong size, and a context that the root did not make or that is over', async (t) => {
  const pair = new Pair(t);
  const offer = await pair.offer('new');
  for (const size of [-1, 1.5, NaN, Infinity, '9' as unknown as number]) await assert.rejects(pair.fetch(offer, size), RangeError);
  const path = pair.path('from', 'a.bin');
  await assert.rejects(pair.from.offer({ ...pair.context }, path), /pass the same context/);
  await assert.rejects(pair.from.withdraw({ ...pair.context }, offer), /pass the same context/);
  await assert.rejects(pair.to.fetch({ ...pair.context }, offer, pair.path('to', 'b.bin'), 9), /pass the same context/);
  pair.contexts.end(pair.context);
  await assert.rejects(pair.from.offer(pair.context, path), /is over/);
});

const contract = `import type { Bootstrap } from '../config/bootstrap.ts';
import type { HubChannel } from '../config/hub-channel.ts';
import type { Data } from './data.ts';
import type { Files } from './files.ts';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
`;
const giver = `${contract}import type { Out } from './out.ts';
export class Giver implements Bootstrap {
  #data; #files; #out;
  constructor(data: Data, files: Files, out: Out) { this.#data = data; this.#files = files; this.#out = out; }
  async handle(context) {
    const path = join(this.#data.path, 'photo.bin');
    await writeFile(path, new Uint8Array([0, 255, 128]));
    return this.#out.produce(context, await this.#files.offer(context, path));
  }
}
`;
const taker = `${contract}import type { In } from './in.ts';
export class Taker implements HubChannel<'files'> {
  #data; #files; #incoming; #offer;
  constructor(data: Data, files: Files, incoming: In) { this.#data = data; this.#files = files; this.#incoming = incoming; }
  async handle(context) {
    this.#offer = (await this.#incoming.consume(context)) ?? this.#offer;
    await this.#files.fetch(context, this.#offer, join(this.#data.path, 'got.bin'), 3);
    return new Response('got it');
  }
}
`;

test('an app gives a file to another one of the same root', async (t) => {
  const fixtures = new Fixtures(t);
  const dataDir = fixtures.temporaryDir();
  const dirs = [];
  for (const [name, entry] of [['giver', giver], ['@scope/taker', taker]]) {
    const dir = fixtures.project({ name, cfInfra: { pathUrl: `https://app.invalid/${name.split('/').at(-1)}/` } }, entry);
    writeFileSync(join(dir, 'src/data.ts'), "import type { Folder } from '../config/folder.ts';\nexport interface Data extends Folder {}\n");
    writeFileSync(join(dir, 'src/files.ts'), "import type { FileShare } from '../config/file-share.ts';\nexport interface Files extends FileShare {}\n");
    if (name === 'giver') writeFileSync(join(dir, 'src/out.ts'), "import type { StateProducer } from '../config/state-producer.ts';\nexport interface Out extends StateProducer<'files'> {}\n");
    else writeFileSync(join(dir, 'src/in.ts'), "import type { StateConsumer } from '../config/state-consumer.ts';\nexport interface In extends StateConsumer {}\n");
    await fixtures.configure(dir);
    dirs.push(dir);
  }
  // Left from a sudden stop.
  const left = join(dataDir, '.incoming', '@scope', 'taker');
  mkdirSync(left, { recursive: true });
  writeFileSync(join(left, 'part'), 'x');
  const root = await serve({ projects: dirs, port: 0, identity, dataDir, clear: false, freshInstances: true });
  t.after(() => root.close());
  assert.equal(await (await fetch(`${root.origin}/giver/`)).text(), 'got it');
  assert.equal(await (await fetch(`${root.origin}/taker/`)).text(), 'got it');
  assert.deepEqual([...readFileSync(join(dataDir, '@scope', 'taker', 'Data', 'got.bin'))], [0, 255, 128]);
  assert.deepEqual(readdirSync(left), []);
});
