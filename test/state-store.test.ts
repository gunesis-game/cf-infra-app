import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { check, wiring } from '../pnpmfile.ts';
import { Fixtures } from './fixtures.ts';

const imports = `import type { Context } from '../config/context.ts';
import type { Mount } from '../config/mount.ts';
import type { StateDescription } from '../config/state-description.ts';
import type { StateFolders } from '../config/state-folders.ts';
import type { StateStore } from '../config/state-store.ts';
`;
const members = 'async handle(context: Context, state: StateDescription) { return new Response(); }';
const store = (parameters = 'folders: StateFolders', declaration = 'export class FileStore implements StateStore'): string =>
  `${imports}${declaration} {\n  constructor(${parameters}) {}\n  ${members}\n}\n`;

const project = (t: TestContext, sources: Record<string, string>, entry?: string): string => {
  const dir = new Fixtures(t).project({}, entry);
  for (const [name, text] of Object.entries(sources)) writeFileSync(join(dir, 'src', name), text);
  return dir;
};

for (const [source, takes] of [
  [store(), ['StateFolders']],
  [store(''), []],
  [store().replace(/ {2}constructor.*\n/, ''), []],
  [store('{ data, backup }: StateFolders'), ['StateFolders']],
  [store('folders: Places').replace('{ StateFolders }', '{ StateFolders as Places }'), ['StateFolders']],
  [store('folders: StateFolders', 'export default class FileStore extends Map<string, string> implements StateStore'), ['StateFolders']],
] as [string, string[]][]) {
  test(`tells the root about the state store: ${source.slice(imports.length).split('\n  async')[0]}`, async (t) => {
    const fixtures = new Fixtures(t);
    const dir = project(t, { 'file-store.ts': source });
    await fixtures.configure(dir);
    assert.deepEqual(check(dir), []);
    assert.deepEqual(fixtures.manifest(dir).exports, { './bootstrap': './src/app.ts', './state-store': './src/file-store.ts' });
    assert.deepEqual(wiring(dir), {
      app: { name: 'App', file: 'src/app.ts', takes: [] },
      stateful: [],
      stateStore: { name: 'FileStore', file: 'src/file-store.ts', takes },
    });
  });
}

for (const [source, expected] of [
  [store('folders: StateFolders, mount: Mount'), /\.\/src\/file-store\.ts: FileStore cannot take "mount: Mount" in its constructor; a class that implements StateStore can only take StateFolders.*from config\/state-folders\.ts/],
  [store('path: string'), /cannot take "path: string"/],
  [store('folders?: StateFolders'), /cannot take "folders\?: StateFolders"/],
  [store('a: StateFolders, b: StateFolders'), /FileStore takes StateFolders more than once/],
  [store().replace('../config/state-folders.ts', './own.ts'), /cannot take "folders: StateFolders"/],
  [store().replace('async handle', 'async answer'), /does not implement StateStore\.handle/],
  [store().replace(/ {2}constructor.*\n/, '').replace('FileStore implements', 'FileStore extends Base implements'), /extends a class, so it needs a constructor of its own/],
  [`${store()}export const x = 1;`, /"export const x = 1;" is not allowed/],
  [store(undefined, 'class FileStore implements StateStore'), /\.\/src\/file-store\.ts: FileStore implements StateStore, so it must be exported, with "export class"/],
  [`${store(undefined, 'class FileStore implements StateStore')}export { FileStore };`, /FileStore implements StateStore, so it must be exported, with "export class"/],
  [store(undefined, 'export abstract class FileStore implements StateStore'), /so it must be exported, with "export class"/],
  [`${store()}class Other implements StateStore { ${members} }`, /Other implements StateStore, so it must be exported/],
] as [string, RegExp][]) {
  test(`rejects the state store: ${source.slice(imports.length).trim()}`, async (t) => {
    const dir = project(t, { 'file-store.ts': source });
    await assert.rejects(new Fixtures(t).configure(dir), expected);
    assert.throws(() => wiring(dir), expected);
  });
}

test('a package has at most one state store', async (t) => {
  const dir = project(t, { 'a.ts': store(), 'b.ts': store() });
  await assert.rejects(new Fixtures(t).configure(dir), /both \.\/src\/a\.ts and \.\/src\/b\.ts implement StateStore; a package can only have one/);
});

test('a state store still needs a Bootstrap', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = project(t, { 'file-store.ts': store() }, '');
  await fixtures.configure(dir);
  await assert.rejects(fixtures.configure(dir), /no class in src\/ implements Bootstrap/);
});

test('one class cannot be both the app and the state store', async (t) => {
  const entry = `import type { Bootstrap } from '../config/bootstrap.ts';\n${store('', 'export class App implements Bootstrap, StateStore')}`;
  await assert.rejects(new Fixtures(t).configure(project(t, {}, entry)), /App cannot implement both Bootstrap and StateStore/);
});

for (const [type, file] of [['StateFolders', '../config/state-folders.ts'], ['FileStore', './file-store.ts']]) {
  test(`an app cannot take ${type}`, async (t) => {
    const fixtures = new Fixtures(t);
    const entry = `import type { ${type} } from '${file}';\n${fixtures.plugin.replace('{\n', `{\n  constructor(it: ${type}) {}\n`)}`;
    await assert.rejects(fixtures.configure(project(t, { 'file-store.ts': store() }, entry)), new RegExp(`App cannot take "it: ${type}"`));
  });
}

test('the package of the state store can keep data like any app', async (t) => {
  const fixtures = new Fixtures(t);
  const notes = "import type { Stateful } from '../config/stateful.ts';\nexport interface Notes extends Stateful<{ text: string }> {}\n";
  const entry = `import type { Notes } from './notes.ts';\n${fixtures.plugin.replace('{\n', '{\n  constructor(notes: Notes) {}\n')}`;
  const dir = project(t, { 'file-store.ts': store(), 'notes.ts': notes }, entry);
  await fixtures.configure(dir);
  assert.deepEqual(wiring(dir).app.takes, ['Notes']);
  assert.deepEqual(wiring(dir).stateStore?.takes, ['StateFolders']);
});

test('another StateStore, or one in a test, is the project\'s own business', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = project(t, { 'mine.ts': store().replace('../config/state-store.ts', './own.ts'), 'fake.test.ts': store() });
  await fixtures.configure(dir);
  assert.equal('stateStore' in wiring(dir), false);
  assert.deepEqual(fixtures.manifest(dir).exports, { './bootstrap': './src/app.ts' });
});
