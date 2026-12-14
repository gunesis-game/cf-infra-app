import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { check, wiring } from '../pnpmfile.ts';
import { Fixtures } from './fixtures.ts';

const imports = `import type { Bootstrap } from '../config/bootstrap.ts';
import type { GroupChannel } from '../config/group-channel.ts';
import type { HubChannel } from '../config/hub-channel.ts';
`;
const app = (implemented: string, body = 'async handle() { return new Response(); }'): string => `${imports}export class App implements ${implemented} { ${body} }\n`;

for (const [source, channel] of [
  [app('Bootstrap'), undefined],
  [app('GroupChannel'), 'group'],
  [app('HubChannel'), 'hub'],
  [app('Group').replace('{ GroupChannel }', '{ GroupChannel as Group }'), 'group'],
  [app('HubChannel, Iterable'), 'hub'],
] as [string, string | undefined][]) {
  test(`tells the root the channel: ${source.slice(imports.length).split('{')[0].trim()}`, async (t) => {
    const fixtures = new Fixtures(t);
    const dir = fixtures.project({}, source);
    await fixtures.configure(dir);
    assert.deepEqual(check(dir), []);
    assert.deepEqual(fixtures.manifest(dir).exports, { './bootstrap': './src/app.ts' });
    assert.deepEqual(wiring(dir), { app: { name: 'App', file: 'src/app.ts', takes: [] }, ...(channel && { channel }), stateful: [], hydration: [] });
  });
}

for (const [source, expected] of [
  [app('GroupChannel, HubChannel'), /implements GroupChannel and HubChannel; it can only implement one of them/],
  [app('Bootstrap, GroupChannel'), /implements Bootstrap and GroupChannel; it can only implement one of them/],
  [app('GroupChannel', ''), /does not implement GroupChannel\.handle/],
  [app('HubChannel', ''), /does not implement HubChannel\.handle/],
  [`${app('GroupChannel')}export class Second implements HubChannel { handle() {} }`, /only export one class per file/],
] as [string, RegExp][]) {
  test(`rejects: ${source.slice(imports.length).trim()}`, async (t) => {
    const dir = new Fixtures(t).project({}, source);
    await assert.rejects(new Fixtures(t).configure(dir), expected);
    assert.throws(() => wiring(dir), expected);
  });
}

test('rejects an app on two channels with a class for each', async (t) => {
  const dir = new Fixtures(t).project({}, app('GroupChannel'));
  writeFileSync(join(dir, 'src/other.ts'), app('HubChannel'));
  await assert.rejects(new Fixtures(t).configure(dir), /both \.\/src\/app\.ts and \.\/src\/other\.ts implement Bootstrap or GroupChannel or HubChannel/);
});

test('a channel that is not from the contract does not count', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project({}, app('Bootstrap, GroupChannel').replace('../config/group-channel.ts', './own.ts'));
  await fixtures.configure(dir);
  assert.equal('channel' in wiring(dir), false);
});

for (const implemented of ['Bootstrap', 'GroupChannel']) {
  test(`rejects an app that takes a StateStore and implements ${implemented}`, async (t) => {
    const entry = `import type { Files } from './files.ts';\n${app(implemented, 'constructor(files: Files) {} async handle() { return new Response(); }')}`;
    const dir = new Fixtures(t).project({}, entry);
    writeFileSync(join(dir, 'src/files.ts'), "import type { StateStore } from '../config/state-store.ts';\nexport interface Files extends StateStore<{}> {}\n");
    const expected = new RegExp(`\\./src/app\\.ts: App must implement HubChannel instead of ${implemented}, because Files extends StateStore`);
    await assert.rejects(new Fixtures(t).configure(dir), expected);
    assert.throws(() => wiring(dir), expected);
  });
}
