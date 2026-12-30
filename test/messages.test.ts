import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { check, wiring } from '../pnpmfile.ts';
import { Fixtures } from './fixtures.ts';

const imports = `import type { Folder } from '../config/folder.ts';
import type { StateConsumer } from '../config/state-consumer.ts';
import type { StateProducer } from '../config/state-producer.ts';
`;
const notes = `${imports}export interface Notes extends StateProducer<'notes'> {}\n`;
const incoming = `${imports}export interface Incoming extends StateConsumer {}\n`;
const data = `${imports}export interface Data extends Folder {}\n`;
const all = { 'notes.ts': notes, 'incoming.ts': incoming, 'data.ts': data };
const app = (parameters = 'notes: Notes, incoming: Incoming, data: Data', implemented = "HubChannel<'chat'>"): string => `import type { Bootstrap } from '../config/bootstrap.ts';
import type { GroupChannel } from '../config/group-channel.ts';
import type { HubChannel } from '../config/hub-channel.ts';
${imports}import type { Data } from './data.ts';
import type { Incoming } from './incoming.ts';
import type { Notes } from './notes.ts';
export class App implements ${implemented} {
  constructor(${parameters}) {}
  async handle() { return new Response(); }
}
`;

const project = (t: TestContext, sources: Record<string, string>, entry: string): string => {
  const dir = new Fixtures(t).project({}, entry);
  for (const [name, text] of Object.entries(sources)) writeFileSync(join(dir, 'src', name), text);
  return dir;
};

test('tells the root what an app sends, gets and keeps', async (t) => {
  const dir = project(t, all, app('data: Data, notes: Notes, incoming: Incoming'));
  await new Fixtures(t).configure(dir);
  assert.deepEqual(check(dir), []);
  assert.deepEqual(wiring(dir), {
    app: { name: 'App', file: 'src/app.ts', takes: ['Data', 'Notes', 'Incoming'] },
    channel: { kind: 'hub', name: 'chat' },
    producers: [{ name: 'Notes', file: 'src/notes.ts', channel: 'notes' }],
    consumer: { name: 'Incoming', file: 'src/incoming.ts' },
    folders: [{ name: 'Data', file: 'src/data.ts' }],
    userFiles: [],
    sharedUserFiles: [],
  });
});

for (const implemented of ['Bootstrap', "GroupChannel<'chat'>", "HubChannel<'chat'>"]) {
  test(`an app with ${implemented} can send and keep`, async (t) => {
    const dir = project(t, { 'notes.ts': notes, 'data.ts': data }, app('notes: Notes, data: Data', implemented));
    await new Fixtures(t).configure(dir);
    const found = wiring(dir);
    assert.deepEqual([found.producers.length, found.folders.length, 'consumer' in found], [1, 1, false]);
  });
}

test('an app can have any number of producers and folders, also for the same channel and its own', async (t) => {
  const more = `${notes}export interface Again extends StateProducer<"notes"> {}\nexport interface Own extends StateProducer<'chat'> {}\n`;
  const folders = `${data}export interface Backup extends Folder {}\n`;
  const entry = app('notes: Notes, again: Again, own: Own, data: Data, backup: Backup').replace('{ Notes }', '{ Again, Notes, Own }').replace('{ Data }', '{ Backup, Data }');
  const dir = project(t, { 'notes.ts': more, 'data.ts': folders }, entry);
  await new Fixtures(t).configure(dir);
  assert.deepEqual(wiring(dir).producers.map(({ name, channel }) => [name, channel]), [['Notes', 'notes'], ['Again', 'notes'], ['Own', 'chat']]);
  assert.deepEqual(wiring(dir).folders.map(({ name }) => name), ['Data', 'Backup']);
});

const files = `import type { UserFiles } from '../config/user-files.ts';
export interface Journal extends UserFiles {}
export interface Settings extends UserFiles {}
`;

test('tells the root which files of the user an app keeps, on a channel or not', async (t) => {
  const entry = app('journal: Journal, notes: Notes, settings: Settings', 'Bootstrap').replace('{ Data }', '{ Journal, Settings }').replace("'./data.ts'", "'./files.ts'");
  const dir = project(t, { 'notes.ts': notes, 'files.ts': files }, entry);
  await new Fixtures(t).configure(dir);
  assert.deepEqual(check(dir), []);
  const found = wiring(dir);
  assert.deepEqual([found.app.takes, found.userFiles, found.folders], [
    ['Journal', 'Notes', 'Settings'],
    [{ name: 'Journal', file: 'src/files.ts' }, { name: 'Settings', file: 'src/files.ts' }],
    [],
  ]);
});

for (const [source, parameters, expected] of [
  [files, 'journal: Journal', /App must take Settings in its constructor, because Settings extends UserFiles/],
  [files.replace('Journal extends UserFiles {}', 'Journal extends UserFiles { x: 1 }'), 'journal: Journal, settings: Settings', /Journal cannot have members of its own/],
  [files.replace('Settings extends', 'Notes extends'), 'journal: Journal', /Notes extends StateProducer, but the one in \.\/src\/files\.ts extends UserFiles; give each its own name/],
  [`${files}class Own implements Journal {}`, 'journal: Journal, settings: Settings', /Own cannot implement Journal, because the root does; the app can take an interface that extends UserFiles/],
  [`${files}import type { UserFiles as U } from '../config/user-files.ts';\nclass Own implements U {}`, 'journal: Journal, settings: Settings', /Own cannot implement UserFiles, because the root does/],
] as [string, string, RegExp][]) {
  test(`rejects files of the user: ${expected.source.slice(0, 40)}`, async (t) => {
    const entry = app(`notes: Notes, ${parameters}`, 'Bootstrap').replace('{ Data }', '{ Journal, Settings }').replace("'./data.ts'", "'./files.ts'");
    const dir = project(t, { 'notes.ts': notes, 'files.ts': source }, entry);
    await assert.rejects(new Fixtures(t).configure(dir), expected);
  });
}

const album = "import type { SharedUserFiles } from '../config/shared-user-files.ts';\nexport interface Album extends SharedUserFiles {}\n";
const sharing = (parameters: string, implemented: string, body = ''): string => app(parameters, implemented)
  .replace("import type { Notes } from './notes.ts'", "import type { Album } from './album.ts'")
  .replace(/(export class App .*\{\n)/, `$1${body}`);

test('tells the root which files an app has together with others on its channel', async (t) => {
  const dir = project(t, { 'data.ts': data, 'album.ts': album }, sharing('data: Data, album: Album', "GroupChannel<'notes'>", '  readonly #album: Album;\n  add() { return this.#album.save(); }\n'));
  await new Fixtures(t).configure(dir);
  assert.deepEqual(check(dir), []);
  const found = wiring(dir);
  assert.deepEqual([found.app.takes, found.sharedUserFiles, found.userFiles, found.channel?.name], [['Data', 'Album'], [{ name: 'Album', file: 'src/album.ts' }], [], 'notes']);
});

test('rejects shared files in an app that is on no channel', async (t) => {
  const dir = project(t, { 'album.ts': album }, sharing('album: Album', 'Bootstrap'));
  const expected = /\.\/src\/app\.ts: App must implement GroupChannel or HubChannel instead of Bootstrap, because Album extends SharedUserFiles/;
  await assert.rejects(new Fixtures(t).configure(dir), expected);
  assert.throws(() => wiring(dir), expected);
});

for (const [body, call] of [
  ['  readonly #album: Album;\n  add() { return this.#album.save(); }\n', 'this.#album.save'],
  ['  #album: Album\n  add() { return this\n    .#album\n    .fetch(); }\n', 'this.#album.fetch'],
  ['  readonly #album: Album;\n  add() { return this.#album.read(); } // this.#album.save()\n'],
  ['  readonly #album;\n  add() { return this.#album.save(); }\n'],
  ['  readonly #page: Page;\n  readonly #album: Album;\n  add() { this.#page.save(); return fetch(this.#page.url); }\n'],
] as [string, string?][]) {
  test(`without a folder, ${call === undefined ? 'accepts' : 'rejects'}: ${body.trim()}`, async (t) => {
    const dir = project(t, { 'album.ts': album }, sharing('album: Album', "HubChannel<'notes'>", body));
    const configured = new Fixtures(t).configure(dir);
    if (call === undefined) await configured;
    else await assert.rejects(configured, new RegExp(`\\./src/app\\.ts: ${call} copies a file to or from a folder of the app, so the package also needs an interface that extends Folder`));
  });
}

test('the interfaces of the contract can be imported under another name', async (t) => {
  const renamed = Object.fromEntries(Object.entries(all).map(([name, text]) => [name, text
    .replace('{ Folder }', '{ Folder as F }').replace('extends Folder', 'extends F')
    .replace('{ StateConsumer }', '{ StateConsumer as C }').replace('extends StateConsumer', 'extends C')
    .replace('{ StateProducer }', '{ StateProducer as P }').replace('extends StateProducer', 'extends P')]));
  const dir = project(t, renamed, app());
  await new Fixtures(t).configure(dir);
  assert.deepEqual(wiring(dir).app.takes, ['Notes', 'Incoming', 'Data']);
});

const unnamed = /\.\/src\/notes\.ts: Notes must name its channel with a fixed text, such as "StateProducer<'notes'>"/;
for (const [file, source, expected] of [
  ['notes.ts', notes.replace("<'notes'>", ''), unnamed],
  ['notes.ts', notes.replace("'notes'", 'string'), unnamed],
  ['notes.ts', notes.replace("'notes'", "''"), unnamed],
  ['notes.ts', notes.replace("'notes'", "'a' | 'b'"), unnamed],
  ['notes.ts', notes.replace("'notes'", '`a`'), unnamed],
  ['notes.ts', notes.replace('> {}', '>, Iterable<string> {}'), /Notes can only extend StateProducer/],
  ['incoming.ts', incoming.replace('StateConsumer {}', 'StateConsumer<string> {}'), /Incoming must extend StateConsumer without anything between angle brackets/],
  ['incoming.ts', `${incoming}export interface Other extends StateConsumer {}`, /Other extends StateConsumer, and so does Incoming in \.\/src\/incoming\.ts; a package can only have one/],
  ['incoming.ts', incoming.replace('export interface', 'interface'), /Incoming extends StateConsumer, so it must be exported/],
  ['data.ts', data.replace('Folder {}', 'Folder<string> {}'), /Data must extend Folder without anything between angle brackets/],
  ['data.ts', data.replace('Folder {}', 'Folder { x: 1 }'), /Data cannot have members of its own/],
  ['data.ts', data.replace('Data extends', 'Mount extends'), /Mount extends Folder, so it cannot have the name of an interface in config\//],
  ['data.ts', data.replace('Data extends', 'Notes extends'), /Notes extends StateProducer, but the one in \.\/src\/data\.ts extends Folder; give each its own name/],
  ['data.ts', `${data}class Own implements Data {}`, /Own cannot implement Data, because the root does; the app can take an interface that extends Folder in its constructor/],
  ['data.ts', `${data}class Own implements StateConsumer {}`, /Own cannot implement StateConsumer, because the root does/],
  ['data.ts', `${data}class Own implements StateProducer<'a'> {}`, /Own cannot implement StateProducer, because the root does/],
] as [string, string, RegExp][]) {
  test(`rejects: ${source.slice(imports.length).trim()}`, async (t) => {
    const dir = project(t, { ...all, [file]: source }, app());
    await assert.rejects(new Fixtures(t).configure(dir), expected);
    assert.throws(() => wiring(dir), expected);
  });
}

test('rejects a consumer in an app that is on no channel', async (t) => {
  const dir = project(t, { 'incoming.ts': incoming }, app('incoming: Incoming', 'Bootstrap'));
  const expected = /\.\/src\/app\.ts: App must implement GroupChannel or HubChannel instead of Bootstrap, because Incoming extends StateConsumer/;
  await assert.rejects(new Fixtures(t).configure(dir), expected);
  assert.throws(() => wiring(dir), expected);
});

for (const [parameters, expected] of [
  ['notes: Notes, incoming: Incoming', /App must take Data in its constructor, because Data extends Folder/],
  ['notes: Notes, incoming: Incoming, a: Data, b: Data', /App takes Data more than once/],
  ['notes: Notes, incoming: Incoming, data: Folder', /App cannot take "data: Folder".*StateProducer, StateConsumer, Folder, UserFiles, SharedUserFiles or ChildProcesses/],
  ["notes: StateProducer<'notes'>, incoming: Incoming, data: Data", /App cannot take "notes: StateProducer<'notes'>"/],
] as [string, RegExp][]) {
  test(`rejects the constructor parameters (${parameters})`, async (t) => {
    await assert.rejects(new Fixtures(t).configure(project(t, all, app(parameters))), expected);
  });
}

test('other interfaces with these names, or a stand-in in a test, are the project\'s own business', async (t) => {
  const fixtures = new Fixtures(t);
  const own = "import type { Folder, StateConsumer } from './own.ts';\ninterface Mine extends Folder { x: 1 }\nclass Own implements StateConsumer, Mine {}\n";
  const dir = project(t, { 'mine.ts': own, 'fake.test.ts': `${imports}class Fake implements StateConsumer {}\n` }, fixtures.plugin);
  await fixtures.configure(dir);
  assert.deepEqual(wiring(dir), { app: { name: 'App', file: 'src/app.ts', takes: [] }, producers: [], folders: [], userFiles: [], sharedUserFiles: [] });
});
