import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { startTestRoot } from '../pnpmfile.ts';
import type { StopContext } from '../src/contract/stop-context.ts';
import { TestFileCopier } from '../src/testing/test-file-copier.ts';
import { TestFileFailures } from '../src/testing/test-file-failures.ts';
import { TestFileRules } from '../src/testing/test-file-rules.ts';
import { TestFolderCopies } from '../src/testing/test-folder-copies.ts';
import { TestFolderPaths } from '../src/testing/test-folder-paths.ts';
import { TestKnownContexts } from '../src/testing/test-known-contexts.ts';
import { TestSharedUserFiles } from '../src/testing/test-shared-user-files.ts';
import { TestUserFiles } from '../src/testing/test-user-files.ts';
import { TestSharedStore } from '../src/testing/test-shared-store.ts';
import { TestTurns } from '../src/testing/test-turns.ts';
import { Fixtures } from './fixtures.ts';

const identity = { user: 'u1', email: 'u1@example.test' };
const other = { user: 'u2', email: 'u2@example.test' };

/** Files of one user, and shared files as two users have them, of an app with one folder. */
class Setup {
  readonly context = { identity } as unknown as StopContext;
  readonly contexts = new TestKnownContexts();
  readonly stopped = new AbortController();
  readonly dir: string;
  readonly mine: TestUserFiles;
  readonly shared: TestSharedUserFiles;
  readonly theirs: TestSharedUserFiles;

  constructor(t: TestContext, copier: TestFileCopier = new TestFileCopier(4, 50)) {
    this.dir = new Fixtures(t).temporaryDir();
    for (const name of ['folder', 'incoming', 'outside']) mkdirSync(join(this.dir, name));
    this.contexts.add(this.context, undefined);
    const copies = new TestFolderCopies(new TestFolderPaths([this.path('folder')]), this.path('incoming'), copier, this.stopped.signal);
    const failures = new TestFileFailures({ error: () => undefined } as unknown as Console);
    const turns = new TestTurns();
    const store = new TestSharedStore(this.path('shared'), turns);
    this.mine = new TestUserFiles(this.path('mine'), copies, new TestFileRules(), this.contexts, failures, turns);
    this.shared = new TestSharedUserFiles(store, identity, copies, new TestFileRules(), this.contexts, failures);
    this.theirs = new TestSharedUserFiles(store, other, copies, new TestFileRules(), this.contexts, failures);
  }

  path(...names: string[]): string {
    return join(this.dir, ...names);
  }

  /** Creates a file in the folder of the app, and returns its path. */
  file(content: string | Uint8Array, name = 'a.bin'): string {
    writeFileSync(this.path('folder', name), content);
    return this.path('folder', name);
  }

  text(name: string): string {
    return readFileSync(this.path('folder', name), 'utf8');
  }

  assertNothingLeft(): void {
    assert.deepEqual(readdirSync(this.path('incoming')), []);
  }
}

const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);

for (const kind of ['mine', 'shared'] as const) {
  test(`${kind}: keeps any file, and copies it to and from a folder`, async (t) => {
    const setup = new Setup(t);
    const { context } = setup;
    const files = setup[kind];
    const target = setup.file('old', 'b.bin');
    assert.ok(!(await files.fetch(context, 'holiday/photo.png', target, 256)));
    assert.equal(setup.text('b.bin'), 'old');
    await files.save(context, 'holiday/photo.png', setup.file(bytes));
    assert.ok(await files.fetch(context, 'holiday/photo.png', target, 256));
    assert.deepEqual(new Uint8Array(readFileSync(target)), bytes);
    await files.save(context, 'empty', setup.file(''));
    assert.ok(await files.fetch(context, 'empty', target, 0));
    assert.equal(setup.text('b.bin'), '');
    setup.assertNothingLeft();
  });

  test(`${kind}: text and copies are for the same files, and folders are only part of a path`, async (t) => {
    // Large steps, for the large file.
    const setup = new Setup(t, new TestFileCopier(1024 * 1024, 50));
    const { context } = setup;
    const files = setup[kind];
    const text = '\uFEFF# Notes\r\né\u{1F600}\n';
    await files.write(context, 'holiday/con/notes.md', text);
    await files.write(context, 'holiday', 'a file too');
    await files.save(context, 'saved.md', setup.file(text));
    const read = async (path: string): Promise<unknown> => {
      const found = await files.read(context, path);
      return typeof found === 'object' ? found.text : found;
    };
    assert.deepEqual([await read('holiday/con/notes.md'), await read('holiday'), await read('saved.md'), await read('holiday/con')], [text, 'a file too', text, undefined]);
    const sizes = (await files.list(context)).map(({ path, size }) => [path, size]).sort();
    assert.deepEqual(sizes, [['holiday', 10], ['holiday/con/notes.md', Buffer.byteLength(text)], ['saved.md', Buffer.byteLength(text)]]);
    await files.save(context, 'binary', setup.file(new Uint8Array([255, 0])));
    await assert.rejects(files.read(context, 'binary'), (error: Error & { reason?: string }) => error instanceof TypeError && error.reason === undefined);
    await files.save(context, 'large', setup.file(new Uint8Array(10_000_001)));
    await assert.rejects(files.read(context, 'large'), { name: 'UserFilesError', reason: 'too-large' });
  });

  test(`${kind}: refuses wrong values without a reason`, async (t) => {
    const setup = new Setup(t);
    const { context } = setup;
    const files = setup[kind];
    const source = setup.file('new');
    writeFileSync(setup.path('outside', 'a.bin'), 'secret');
    // A junction, because a link to a file needs a special permission on Windows.
    symlinkSync(setup.path('outside'), setup.path('folder', 'link'), 'junction');
    mkdirSync(setup.path('folder', 'sub'));
    await files.write(context, 'a', 'text');
    const refused = (expected: RegExp) => (error: Error & { reason?: string }) => expected.test(error.message) && error.reason === undefined;
    for (const path of ['', '/a', 'a/', 'a//b', '../a', 'a/..', 'a/B', 'a\\b', `a/${'x'.repeat(33)}`, undefined as unknown as string]) {
      await assert.rejects(files.read(context, path), refused(/is not the path of a file/), path);
      await assert.rejects(files.save(context, path, source), refused(/is not the path of a file/), path);
    }
    const outside = /is not in a folder of the app/;
    for (const [path, expected] of [
      [setup.path('outside', 'a.bin'), outside],
      [setup.path('folder', 'link', 'a.bin'), outside],
      [`${setup.path('folder')}/../outside/a.bin`, outside],
      ['a.bin', /is not a full path/],
      [setup.path('folder', 'none'), /there is no file/],
    ] as [string, RegExp][]) await assert.rejects(files.save(context, 'b', path), refused(expected), path);
    for (const [path, expected] of [
      [setup.path('outside', 'b.bin'), outside],
      [setup.path('folder', 'link', 'b.bin'), outside],
      ['b.bin', /is not a full path/],
      [setup.path('folder', 'none', 'b.bin'), /does not exist/],
      [setup.path('folder', 'sub'), /is not a file/],
    ] as [string, RegExp][]) await assert.rejects(files.fetch(context, 'a', path, 100), refused(expected), path);
    for (const size of [-1, 1.5, NaN, Infinity, '9' as unknown as number]) await assert.rejects(files.fetch(context, 'a', source, size), RangeError);
    for (const action of [
      (one: StopContext) => files.read(one, 'a'), (one: StopContext) => files.list(one), (one: StopContext) => files.write(one, 'a', 'x'),
      (one: StopContext) => files.save(one, 'a', source), (one: StopContext) => files.fetch(one, 'a', source, 9), (one: StopContext) => files.remove(one, 'a', 'x'),
    ]) await assert.rejects(action({ ...context }), refused(/pass the same context/));
    assert.deepEqual([readdirSync(setup.path('outside')), setup.text('a.bin')], [['a.bin'], 'new']);
    assert.deepEqual((await files.list(context)).map(({ path }) => path), ['a']);
  });

  test(`${kind}: a file that is too large, or a stopped app, leaves everything as it was`, async (t) => {
    const setup = new Setup(t);
    const { context } = setup;
    const files = setup[kind];
    await files.save(context, 'a', setup.file('12345'));
    const target = setup.file('old', 'b.bin');
    await assert.rejects(files.fetch(context, 'a', target, 4), { reason: 'too-large' });
    setup.stopped.abort();
    await assert.rejects(files.fetch(context, 'a', target, 5), { reason: 'unavailable' });
    await assert.rejects(files.save(context, 'b', target), { reason: 'unavailable' });
    assert.equal(setup.text('b.bin'), 'old');
    assert.equal((await files.list(context)).length, 1);
    setup.assertNothingLeft();
  });

  for (const code of ['ENOSPC', 'EDQUOT']) {
    test(`${kind}: ${code} means that there is no space`, async (t) => {
      const fail = async () => { throw Object.assign(new Error('no space'), { code }); };
      const setup = new Setup(t, { copy: fail, copyFrom: fail } as unknown as TestFileCopier);
      const files = setup[kind];
      await files.write(setup.context, 'a', 'x');
      await assert.rejects(files.save(setup.context, 'b', setup.file('x')), { reason: 'full' });
      await assert.rejects(files.fetch(setup.context, 'a', setup.path('folder', 'b.bin'), 9), { reason: 'full' });
    });
  }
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

for (const [name, change] of [
  ['grows', (setup) => appendFileSync(setup.path('folder', 'a.bin'), 'more')],
  ['gets shorter', (setup) => writeFileSync(setup.path('folder', 'a.bin'), '1')],
  ['gets other content of the same size', (setup) => writeFileSync(setup.path('folder', 'a.bin'), 'abcdefghij')],
  ['is replaced', (setup) => renameSync(setup.file('1234567890', 'c.bin'), setup.path('folder', 'a.bin'))],
  ['is removed', (setup) => rmSync(setup.path('folder', 'a.bin'))],
] as [string, (setup: Setup) => void][]) {
  test(`saves nothing when the file of the app ${name} meanwhile`, async (t) => {
    const setup = new Setup(t);
    await setup.mine.write(setup.context, 'a', 'old');
    const source = setup.file('1234567890');
    // Replacing an open file fails on Windows, and then the copy is whole.
    let changed = true;
    await during(t, () => { try { change(setup); } catch { changed = false; } });
    const saved = setup.mine.save(setup.context, 'a', source);
    if (await saved.then(() => true, (error) => { assert.equal(error.reason, 'unavailable'); return false; })) assert.equal(changed, false);
    else assert.equal(await setup.mine.read(setup.context, 'a'), 'old');
    setup.assertNothingLeft();
  });
}

for (const kind of ['mine', 'shared'] as const) {
  test(`${kind}: a file can be replaced and removed while it is copied, and the copy is the old one`, async (t) => {
    const setup = new Setup(t);
    const { context } = setup;
    const files = setup[kind];
    const revision = await files.write(context, 'a', '1234567890') as string;
    let replaced: Promise<unknown> = Promise.resolve();
    await during(t, () => { replaced = files.write(context, 'a', 'new', revision).then((next) => files.remove(context, 'a', next as string)); });
    assert.ok(await files.fetch(context, 'a', setup.path('folder', 'b.bin'), 10));
    await replaced;
    assert.equal(setup.text('b.bin'), '1234567890');
    assert.deepEqual(await files.list(context), []);
  });
}

test('nobody overwrites or removes a change of a shared file that they have not seen', async (t) => {
  const setup = new Setup(t);
  const { context, shared, theirs } = setup;
  const changed = { name: 'UserFilesError', reason: 'changed' };
  const first = await shared.write(context, 'plan.md', 'one');
  assert.deepEqual(await theirs.read(context, 'plan.md'), { text: 'one', revision: first });
  assert.equal(await theirs.fetch(context, 'plan.md', setup.path('folder', 'plan'), 3), first);
  const second = await theirs.save(context, 'plan.md', setup.file('two'), first);
  assert.notEqual(second, first);
  for (const revision of [first, undefined, '', 'made up']) {
    await assert.rejects(shared.write(context, 'plan.md', 'mine', revision), changed);
    await assert.rejects(shared.save(context, 'plan.md', setup.file('mine'), revision), changed);
  }
  await assert.rejects(shared.remove(context, 'plan.md', first), changed);
  assert.deepEqual(await shared.read(context, 'plan.md'), { text: 'two', revision: second });
  await shared.remove(context, 'plan.md', second);
  assert.equal(await theirs.read(context, 'plan.md'), undefined);
  // Also after the file is gone, and the same content does not get an old revision.
  await assert.rejects(theirs.write(context, 'plan.md', 'three', second), changed);
  await assert.rejects(theirs.remove(context, 'plan.md', second), changed);
  assert.equal([first, second].includes(await theirs.write(context, 'plan.md', 'two')), false);
  await assert.rejects(shared.remove(context, 'plan.md', undefined as unknown as string), TypeError);
  await assert.rejects(shared.write(context, 'plan.md', 'x', 1 as unknown as string), TypeError);
  assert.equal(readdirSync(setup.path('shared', 'content')).length, 1);
  setup.assertNothingLeft();
});

test('of many changes of the same revision, one succeeds', async (t) => {
  const { context, shared, theirs } = new Setup(t);
  const revision = await shared.write(context, 'a', 'start');
  const results = await Promise.allSettled(Array.from({ length: 20 }, (_, index) => (index % 2 ? shared : theirs).write(context, 'a', String(index), revision)));
  const done = results.filter(({ status }) => status === 'fulfilled');
  assert.equal(done.length, 1);
  assert.equal((await shared.read(context, 'a'))?.revision, (done[0] as PromiseFulfilledResult<string>).value);
  // Changes of different files do not get lost.
  await Promise.all(Array.from({ length: 20 }, (_, index) => shared.write(context, `many/${index}`, 'x')));
  assert.equal((await shared.list(context)).length, 21);
});

test('a file that changes during a long save is not overwritten', async (t) => {
  const setup = new Setup(t);
  const { context, shared, theirs } = setup;
  const revision = await shared.write(context, 'a', 'old');
  const source = setup.file('1234567890');
  let meanwhile: Promise<string> = Promise.resolve('');
  await during(t, () => { meanwhile = theirs.write(context, 'a', 'theirs', revision); });
  await assert.rejects(shared.save(context, 'a', source, revision), { reason: 'changed' });
  assert.deepEqual(await shared.read(context, 'a'), { text: 'theirs', revision: await meanwhile });
  setup.assertNothingLeft();
});

test('tells who saved a shared file last, and when, and lists one whose contents are gone', async (t) => {
  const setup = new Setup(t);
  const { context, shared, theirs } = setup;
  const before = Date.now();
  const first = await shared.write(context, 'a', 'x');
  const second = await theirs.write(context, 'a', 'xyz', first);
  // The name of a member of every object.
  await shared.write(context, 'constructor', '');
  const [file] = await shared.list(context);
  assert.deepEqual({ ...file, savedAt: 0 }, { path: 'a', size: 3, revision: second, savedBy: other, savedAt: 0 });
  assert.ok(file.savedAt.getTime() >= before && file.savedAt.getTime() <= Date.now());
  rmSync(setup.path('shared', 'content', second));
  await assert.rejects(shared.read(context, 'a'), { reason: 'unavailable' });
  assert.deepEqual((await shared.list(context)).map(({ path }) => path), ['a', 'constructor']);
  assert.equal((await shared.read(context, 'constructor'))?.text, '');
});

/** Saves its file for everyone with "/save", and otherwise answers with the files that everyone has. */
const app = (kind: string): string => `import type { ${kind} } from '../config/${kind === 'HubChannel' ? 'hub' : 'group'}-channel.ts';
import type { Album } from './album.ts';
import type { Data } from './data.ts';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
export class App implements ${kind}<'family'> {
  readonly #album: Album;
  readonly #data: Data;
  constructor(album: Album, data: Data) { this.#album = album; this.#data = data; }
  async handle(context) {
    const path = join(this.#data.path, 'photo.bin');
    if (context.request.url.endsWith('/save')) {
      await writeFile(path, new Uint8Array([0, 255, 128]));
      await this.#album.save(context, 'summer/photo.png', path);
    }
    const found = await this.#album.fetch(context, 'summer/photo.png', path, 3);
    return Response.json({ files: await this.#album.list(context), content: found ? [...await readFile(path)] : null });
  }
}
`;

test('apps of one root have files together if their channel and the name of the interface are the same', async (t) => {
  const fixtures = new Fixtures(t);
  const dataDir = fixtures.temporaryDir();
  const dirs: string[] = [];
  for (const [name, entry] of [
    ['one', app('GroupChannel')],
    ['@scope/two', app('GroupChannel')],
    ['channel', app('GroupChannel').replace("'family'", "'Family'")],
    ['name', app('GroupChannel').replaceAll('Album', 'ALBUM')],
  ]) {
    const dir = fixtures.project({ name, cfInfra: { pathUrl: `https://app.invalid/${name.split('/').at(-1)}/` } }, entry);
    writeFileSync(join(dir, 'src/data.ts'), "import type { Folder } from '../config/folder.ts';\nexport interface Data extends Folder {}\n");
    writeFileSync(join(dir, 'src/album.ts'), `import type { SharedUserFiles } from '../config/shared-user-files.ts';\nexport interface ${name === 'name' ? 'ALBUM' : 'Album'} extends SharedUserFiles {}\n`);
    await fixtures.configure(dir);
    dirs.push(dir);
  }
  // Left from a sudden stop.
  const left = join(dataDir, '.incoming', '@scope', 'two');
  mkdirSync(left, { recursive: true });
  writeFileSync(join(left, 'part'), 'x');
  const start = async (user: string, clear = false) => {
    const root = await startTestRoot({ projects: dirs, port: 0, identity: { user, email: `${user}@example.test` }, dataDir, clear, freshInstances: true });
    t.after(() => root.close());
    return { root, get: async (path: string): Promise<any> => (await fetch(`${root.origin}${path}`)).json() };
  };
  const first = await start('u1');
  await first.get('/one/save');
  const found = await first.get('/two/');
  assert.deepEqual([found.content, found.files.length, found.files[0].savedBy.user], [[0, 255, 128], 1, 'u1']);
  assert.deepEqual([(await first.get('/channel/')).files, (await first.get('/name/')).files], [[], []]);
  assert.deepEqual(readdirSync(left), []);
  await first.root.close();
  // Every user has the same ones.
  const second = await start('u2');
  assert.deepEqual((await second.get('/two/')).files, found.files);
  await second.root.close();
  assert.deepEqual((await (await start('u1', true)).get('/one/')).files, []);
});
