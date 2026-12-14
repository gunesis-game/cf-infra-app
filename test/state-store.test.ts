import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { check, wiring } from '../pnpmfile.ts';
import { Fixtures } from './fixtures.ts';

const imports = `import type { Folder } from '../config/folder.ts';
import type { Mount } from '../config/mount.ts';
import type { StateStore } from '../config/state-store.ts';
import type { Stateful } from '../config/stateful.ts';
`;
const store = (needs = '{ data: Folder; backup: Folder }', name = 'Files'): string => `${imports}export interface ${name} extends StateStore<${needs}> {}\n`;
const app = (parameters = 'files: Files', more = ''): string => `import type { HubChannel } from '../config/hub-channel.ts';
${imports}import type { Files } from './files.ts';
${more}export class FileStore implements HubChannel {
  constructor(${parameters}) {}
  async handle() { return new Response(); }
}
`;

const project = (t: TestContext, sources: Record<string, string> = { 'files.ts': store() }, entry: string = app()): string => {
  const dir = new Fixtures(t).project({}, entry);
  for (const [name, text] of Object.entries(sources)) writeFileSync(join(dir, 'src', name), text);
  return dir;
};

for (const [needs, names] of [
  ['{ data: Folder; backup: Folder }', ['data', 'backup']],
  ['{}', []],
  ['{\n  /** The: data; */\n  readonly data: Folder // , x\n  größe: Folder,\n}', ['data', 'größe']],
] as [string, string[]][]) {
  test(`tells the root what the state keeper needs: ${JSON.stringify(needs)}`, async (t) => {
    const fixtures = new Fixtures(t);
    const dir = project(t, { 'files.ts': store(needs) });
    await fixtures.configure(dir);
    assert.deepEqual(check(dir), []);
    assert.deepEqual(fixtures.manifest(dir).exports, { './bootstrap': './src/app.ts' });
    assert.deepEqual(wiring(dir), {
      app: { name: 'FileStore', file: 'src/app.ts', takes: ['Files'] },
      channel: 'hub',
      stateful: [],
      hydration: [],
      stateStore: { name: 'Files', file: 'src/files.ts', needs: names.map((name) => ({ name, kind: 'Folder' })) },
    });
  });
}

test('the interfaces of the contract can be imported under another name', async (t) => {
  const source = store('{ data: Place }').replace('{ Folder }', '{ Folder as Place }').replace('{ StateStore }', '{ StateStore as Keeper }').replace('extends StateStore', 'extends Keeper');
  const dir = project(t, { 'files.ts': source });
  await new Fixtures(t).configure(dir);
  assert.deepEqual(wiring(dir).stateStore?.needs, [{ name: 'data', kind: 'Folder' }]);
});

for (const [source, expected] of [
  [store('{ data: Database }'), /\.\/src\/files\.ts: Files cannot need "data: Database"; it can only need Folder.*from config\/folder\.ts/],
  [store('{ data: string }'), /cannot need "data: string"/],
  [store('{ data: Mount }'), /cannot need "data: Mount"/],
  [store('{ a: Folder; data?: Folder }'), /cannot need "data\?: Folder"/],
  [store('{ data: Folder[] }'), /cannot need "data: Folder\[\]"/],
  [store('{ data: Folder | undefined }'), /cannot need "data: Folder \| undefined"/],
  [store("{ 'data': Folder }"), /cannot need "'data': Folder"/],
  [store().replace('../config/folder.ts', './own.ts'), /cannot need "data: Folder"/],
  [store('{ data: Folder; data: Folder }'), /Files has the need "data" more than once/],
  [store('Folder'), /Files must describe what it needs between braces/],
  [store().replace(/<.*>/, ''), /Files must describe what it needs between braces/],
  [store().replace('export interface', 'interface'), /Files extends StateStore, so it must be exported/],
  [store().replace('> {}', '> { x: 1 }'), /Files cannot have members of its own.*describe what it needs in StateStore/],
  [store().replace('> {}', '>, Iterable<string> {}'), /Files can only extend StateStore/],
  [store() + store('{}', 'Folder').slice(imports.length), /Folder extends StateStore, so it cannot have the name of an interface in config\//],
  [`${store()}class Own implements StateStore<{}> {}`, /\.\/src\/files\.ts: Own cannot implement StateStore, because the root does; describe what the app needs to keep data/],
  [`${store()}class Own implements Files {}`, /Own cannot implement Files, because the root does/],
  [`${store()}export interface Other extends StateStore<{}> {}`, /Other extends StateStore, and so does Files in \.\/src\/files\.ts; a package can only have one/],
  [`${store()}export interface Files extends Stateful<{ a: string }> {}`, /Files extends StateStore, but the one in \.\/src\/files\.ts extends Stateful; give each its own name/],
] as [string, RegExp][]) {
  test(`rejects: ${source.slice(imports.length).trim()}`, async (t) => {
    const dir = project(t, { 'files.ts': source });
    await assert.rejects(new Fixtures(t).configure(dir), expected);
    assert.throws(() => wiring(dir), expected);
  });
}

for (const [parameters, expected] of [
  ['', /FileStore must take Files in its constructor, because Files extends StateStore/],
  ['a: Files, b: Files', /FileStore takes Files more than once/],
  ['files: Files, data: Folder', /FileStore cannot take "data: Folder"/],
  ['files: StateStore<{ data: Folder }>', /FileStore cannot take "files: StateStore<\{ data: Folder \}>"/],
] as [string, RegExp][]) {
  test(`rejects the constructor parameters of the state keeper (${parameters})`, async (t) => {
    await assert.rejects(new Fixtures(t).configure(project(t, undefined, app(parameters))), expected);
  });
}

test('a package has at most one interface that extends StateStore, also in other files', async (t) => {
  const dir = project(t, { 'files.ts': store(), 'more.ts': store('{}', 'More') });
  await assert.rejects(new Fixtures(t).configure(dir), /\.\/src\/more\.ts: More extends StateStore, and so does Files in \.\/src\/files\.ts/);
});

test('the interface cannot be in the file of the app', async (t) => {
  const entry = `${app().replace("import type { Files } from './files.ts';\n", '')}export interface Files extends StateStore<{}> {}\n`;
  await assert.rejects(new Fixtures(t).configure(project(t, {}, entry)), /"export interface Files.*" is not allowed/);
});

test('rejects an app that implements StateStore itself, as in older versions', async (t) => {
  const own = app('').replace('implements HubChannel', 'implements HubChannel, StateStore');
  await assert.rejects(new Fixtures(t).configure(project(t, {}, own)), /FileStore cannot implement StateStore, because the root does/);
});

test('the state keeper can take what any app can', async (t) => {
  const notes = `${imports}export interface Notes extends Stateful<{ text: string }> {}\n`;
  const dir = project(t, { 'files.ts': store(), 'notes.ts': notes }, app('mount: Mount, files: Files, notes: Notes', "import type { Notes } from './notes.ts';\n"));
  await new Fixtures(t).configure(dir);
  assert.deepEqual(wiring(dir).app.takes, ['Mount', 'Files', 'Notes']);
  assert.deepEqual(wiring(dir).stateful.map(({ name }) => name), ['Notes']);
  assert.equal(wiring(dir).stateStore?.name, 'Files');
});

test('another StateStore, or a stand-in in a test, is the project\'s own business', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = project(t, {
    'mine.ts': `${store('Date').replace('../config/state-store.ts', './own.ts')}class Own implements StateStore {}\n`,
    'fake.test.ts': `${imports}class Fake implements StateStore<{}> {}\n`,
  }, fixtures.plugin);
  await fixtures.configure(dir);
  assert.equal('stateStore' in wiring(dir), false);
});
