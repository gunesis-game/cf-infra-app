import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { check, wiring } from '../pnpmfile.ts';
import { Fixtures } from './fixtures.ts';

const contract = `import type { Bootstrap } from '../config/bootstrap.ts';
import type { Mount } from '../config/mount.ts';
import type { Stateful } from '../config/stateful.ts';
`;
const members = 'save(): unknown { return 1; } restore(saved: unknown): void {}';
const stateful = (name: string, constructor = ''): string => `${contract}export class ${name} implements Stateful { ${constructor} ${members} }\n`;
const app = (parameters: string, imports = "import type { Players } from './players.ts';\nimport type { Rooms } from './rooms.ts';"): string =>
  `${contract}${imports}\nexport class App implements Bootstrap {\n  constructor(${parameters}) {}\n  async handle() { return new Response(); }\n}\n`;
const both = { 'players.ts': stateful('Players'), 'rooms.ts': stateful('Rooms') };

const project = (t: TestContext, entry: string, sources: Record<string, string> = both): string => {
  const dir = new Fixtures(t).project({}, entry);
  for (const [name, text] of Object.entries(sources)) {
    mkdirSync(dirname(join(dir, 'src', name)), { recursive: true });
    writeFileSync(join(dir, 'src', name), text);
  }
  return dir;
};

test('tells the root what to create, in order', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = project(t, app('mount: Mount, rooms: Rooms, players: Players'), {
    'players.ts': stateful('Players', 'constructor(mount: Mount) {}'),
    'deep/rooms.ts': stateful('Rooms').replaceAll('../config', '../../config'),
    'helper.ts': 'export class Helper {}\nexport const x = 1;',
  });
  writeFileSync(join(dir, 'src/app.ts'), app('mount: Mount, rooms: Rooms, players: Players').replace('./rooms.ts', './deep/rooms.ts'));
  await fixtures.configure(dir);
  assert.deepEqual(check(dir), []);
  assert.deepEqual(wiring(dir), [
    { name: 'Rooms', file: 'src/deep/rooms.ts', takes: [] },
    { name: 'Players', file: 'src/players.ts', takes: ['Mount'] },
    { name: 'App', file: 'src/app.ts', takes: ['Mount', 'Rooms', 'Players'] },
  ]);
  assert.deepEqual(fixtures.manifest(dir).exports, { './bootstrap': './src/app.ts' });
});

test('an app without Stateful classes only has its Bootstrap', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  await fixtures.configure(dir);
  assert.deepEqual(wiring(dir), [{ name: 'App', file: 'src/app.ts', takes: [] }]);
});

for (const [parameters, imports] of [
  ['players: Players, rooms: Rooms,'],
  ['\n    // the players: Players\n    players: Players, /* , */\n    rooms: Rooms,\n  '],
  ['{ pathUrl }: Mount, players: Players, rooms: Rooms'],
  ['players: P, rooms: Rooms', "import { type Players as P } from './players.ts';\nimport type { Rooms } from './rooms.ts';"],
  ['players: Players, rooms: Anything', "import type { Players } from './players.ts';\nimport type Anything from './rooms.ts';"],
] as [string, string?][]) {
  test(`accepts the constructor parameters (${parameters})`, async (t) => {
    const dir = project(t, app(parameters, imports));
    await new Fixtures(t).configure(dir);
    assert.deepEqual(wiring(dir).at(-1)?.takes.filter((name) => name !== 'Mount'), ['Players', 'Rooms']);
  });
}

for (const [parameters, expected, imports] of [
  ['players: Players', /\.\/src\/app\.ts: App must take Rooms in its constructor, because Rooms implements Stateful/],
  ['players: Players, rooms: Rooms, other: Players', /App takes Players more than once/],
  ['players: Players, rooms: Rooms, a: Mount, b: Mount', /App takes Mount more than once/],
  ['players: Players, rooms: Stateful', /cannot take "rooms: Stateful"/],
  ['players: Players, rooms: Rooms, name: string', /cannot take "name: string"/],
  ['players: Players, rooms: Rooms, cache: Map<string, Map<string, number>> = new Map()', /cannot take "cache: Map<string, Map<string, number>> = new Map\(\)"/],
  ['players: Players, rooms: Rooms, make: (a: string, b: string) => void', /cannot take "make: \(a: string, b: string\) => void"/],
  ['players: Players, rooms?: Rooms', /cannot take "rooms\?: Rooms"/],
  ['players: Players, ...rooms: Rooms[]', /cannot take "\.\.\.rooms: Rooms\[\]"/],
  ['players: Players, rooms: Rooms | undefined', /cannot take "rooms: Rooms \| undefined"/],
  ['players: Players, rooms', /cannot take "rooms"/],
  ['players: Players, rooms: Rooms', /cannot take "rooms: Rooms"/, "import type { Players } from './players.ts';"],
  ['players: Players, rooms: Rooms', /cannot take "rooms: Rooms"/, "import type { Players } from './players.ts';\nimport type { Rooms } from 'rooms.ts';"],
  ['players: Players, rooms: Rooms', /cannot take "rooms: Rooms"/, "import type { Players, Rooms } from './players.ts';"],
] as [string, RegExp, string?][]) {
  test(`rejects the constructor parameters (${parameters})${imports === undefined ? '' : ` with ${imports}`}`, async (t) => {
    const dir = project(t, app(parameters, imports));
    await assert.rejects(new Fixtures(t).configure(dir), expected);
    assert.throws(() => wiring(dir), expected);
  });
}

for (const [source, expected] of [
  [stateful('Players', 'constructor(rooms: Rooms) {}').replace('export', "import type { Rooms } from './rooms.ts';\nexport"), /Players cannot take "rooms: Rooms".*can only take Mount/],
  [stateful('Players', 'constructor(name = "x") {}'), /Players cannot take "name = /],
  [stateful('Players', 'constructor(a: Mount, b: Mount) {}'), /Players takes Mount more than once/],
  [stateful('Players').replace('export ', ''), /\.\/src\/players\.ts: "class Players implements Stateful" must be exported/],
  [stateful('Players').replace('export class', 'export abstract class'), /must be exported, with "export class"/],
  [stateful('Players').replace('export class', 'const hidden = class'), /must be exported/],
  [`${stateful('Players')}class Hidden implements Stateful { ${members} }`, /"class Hidden implements Stateful" must be exported/],
  [`${stateful('Players')}export const x = 1;`, /"export const x = 1;" is not allowed/],
  [stateful('Players').replace('export class Players', 'export default class'), /needs a name/],
  [stateful('Players').replace('Players implements', 'Players extends Base implements'), /extends a class, so it needs a constructor of its own/],
  [stateful('Players').replace(/save\(\): unknown \{.*?\}/, ''), /does not implement Stateful\.save/],
  [stateful('Rooms'), /Rooms implements Stateful, so \.\/src\/rooms\.ts cannot have a class with the same name/],
  [stateful('App'), /App implements Stateful, so \.\/src\/app\.ts cannot have a class with the same name/],
  [stateful('Logger'), /Logger implements Stateful, so it cannot have the name of an interface in config\//],
] as [string, RegExp][]) {
  test(`rejects the Stateful class: ${source.slice(contract.length).trim()}`, async (t) => {
    await assert.rejects(new Fixtures(t).configure(project(t, app('players: Players, rooms: Rooms'), { ...both, 'players.ts': source })), expected);
  });
}

test('accepts a Stateful class that extends another and has its own constructor', async (t) => {
  const source = stateful('Players', 'constructor(mount: Mount) { super(mount); }').replace('Players implements', 'Players extends Base implements');
  await new Fixtures(t).configure(project(t, app('players: Players, rooms: Rooms'), { ...both, 'players.ts': source }));
});

test('rejects one class that implements both interfaces', async (t) => {
  const entry = app('').replace('implements Bootstrap {', `implements Bootstrap, Stateful { ${members}`);
  await assert.rejects(new Fixtures(t).configure(project(t, entry, {})), /App implements both Bootstrap and Stateful/);
});

test('a class with a Stateful interface of its own is the project\'s own business', async (t) => {
  const source = 'import type { Stateful } from \'./mine.ts\';\nclass Own implements Stateful {}\nexport const own = { class: new Own() };';
  const dir = project(t, app('players: Players, rooms: Rooms'), { ...both, 'own.ts': source });
  await new Fixtures(t).configure(dir);
  assert.equal(wiring(dir).length, 3);
});
