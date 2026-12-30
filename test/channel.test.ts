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
  [app("GroupChannel<'notes'>"), { kind: 'group', name: 'notes' }],
  [app('HubChannel<"notes">'), { kind: 'hub', name: 'notes' }],
  [app("Group<'notes'>").replace('{ GroupChannel }', '{ GroupChannel as Group }'), { kind: 'group', name: 'notes' }],
  [app("Iterable<{ a: 'x' }>, HubChannel<'notes'>"), { kind: 'hub', name: 'notes' }],
  [app("HubChannel<\n  // the, name\n  'a, {b}> /ö'\n>"), { kind: 'hub', name: 'a, {b}> /ö' }],
] as [string, object | undefined][]) {
  test(`tells the root the channel: ${source.slice(imports.length).trim()}`, async (t) => {
    const fixtures = new Fixtures(t);
    const dir = fixtures.project({}, source);
    await fixtures.configure(dir);
    assert.deepEqual(check(dir), []);
    assert.deepEqual(fixtures.manifest(dir).exports, { './bootstrap': './src/app.ts' });
    assert.deepEqual(wiring(dir), { app: { name: 'App', file: 'src/app.ts', takes: [] }, ...(channel && { channel }), producers: [], folders: [], userFiles: [], sharedUserFiles: [] });
  });
}

const unnamed = /must name its channel with a fixed text, such as "(Group|Hub)Channel<'notes'>"/;
for (const [source, expected] of [
  [app("GroupChannel<'a'>, HubChannel<'b'>"), /implements GroupChannel and HubChannel; it can only implement one of them/],
  [app("Bootstrap, GroupChannel<'a'>"), /implements Bootstrap and GroupChannel; it can only implement one of them/],
  [app("GroupChannel<'a'>", ''), /does not implement GroupChannel\.handle/],
  [app("HubChannel<'a'>", ''), /does not implement HubChannel\.handle/],
  [`${app("GroupChannel<'a'>")}export class Second implements HubChannel<'b'> { handle() {} }`, /only export one class per file/],
  [app('GroupChannel'), unnamed],
  [app('HubChannel<string>'), unnamed],
  [app("HubChannel<''>"), unnamed],
  [app("HubChannel<' '>"), unnamed],
  [app("HubChannel<'a' | 'b'>"), unnamed],
  [app("HubChannel<'a', 'b'>"), unnamed],
  [app('HubChannel<Name>'), unnamed],
  [app('HubChannel<`a`>'), unnamed],
  [app("HubChannel<'\\x61'>"), unnamed],
  [app('HubChannel<typeof name>'), unnamed],
] as [string, RegExp][]) {
  test(`rejects: ${source.slice(imports.length).trim()}`, async (t) => {
    const dir = new Fixtures(t).project({}, source);
    await assert.rejects(new Fixtures(t).configure(dir), expected);
    assert.throws(() => wiring(dir), expected);
  });
}

test('rejects an app on two channels with a class for each', async (t) => {
  const dir = new Fixtures(t).project({}, app("GroupChannel<'a'>"));
  writeFileSync(join(dir, 'src/other.ts'), app("HubChannel<'b'>"));
  await assert.rejects(new Fixtures(t).configure(dir), /both \.\/src\/app\.ts and \.\/src\/other\.ts implement Bootstrap or GroupChannel or HubChannel/);
});

test('a channel that is not from the contract does not count', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project({}, app('Bootstrap, GroupChannel').replace('../config/group-channel.ts', './own.ts'));
  await fixtures.configure(dir);
  assert.equal('channel' in wiring(dir), false);
});
