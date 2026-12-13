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
const data = (name: string, item = '{ product: string }'): string => `${contract}export interface ${name} extends Stateful<${item}> {}\n`;
const app = (parameters: string, imports = "import type { Orders } from './orders.ts';\nimport type { Rooms } from './rooms.ts';"): string =>
  `${contract}${imports}\nexport class App implements Bootstrap {\n  constructor(${parameters}) {}\n  async handle() { return new Response(); }\n}\n`;
const both = { 'orders.ts': data('Orders'), 'rooms.ts': data('Rooms') };
const product = { name: 'product', type: 'string', list: false, optional: false };

const project = (t: TestContext, entry: string, sources: Record<string, string> = both): string => {
  const dir = new Fixtures(t).project({}, entry);
  for (const [name, text] of Object.entries(sources)) {
    mkdirSync(dirname(join(dir, 'src', name)), { recursive: true });
    writeFileSync(join(dir, 'src', name), text);
  }
  return dir;
};

test('tells the root what to create, and what the data looks like', async (t) => {
  const fixtures = new Fixtures(t);
  const entry = app('mount: Mount, rooms: Rooms, orders: Orders').replace('./rooms.ts', './deep/rooms.ts');
  const dir = project(t, entry, {
    'orders.ts': data('Orders'),
    'deep/rooms.ts': data('Rooms', '{ size?: number }').replaceAll('../config', '../../config'),
    'helper.ts': 'export class Helper {}\nexport const x = 1;',
  });
  await fixtures.configure(dir);
  assert.deepEqual(check(dir), []);
  assert.deepEqual(wiring(dir), {
    app: { name: 'App', file: 'src/app.ts', takes: ['Mount', 'Rooms', 'Orders'] },
    stateful: [
      { name: 'Rooms', file: 'src/deep/rooms.ts', fields: [{ name: 'size', type: 'number', list: false, optional: true }] },
      { name: 'Orders', file: 'src/orders.ts', fields: [product] },
    ],
    hydration: [],
  });
  assert.deepEqual(fixtures.manifest(dir).exports, { './bootstrap': './src/app.ts' });
});

test('an app without data only has its Bootstrap', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  await fixtures.configure(dir);
  assert.deepEqual(wiring(dir), { app: { name: 'App', file: 'src/app.ts', takes: [] }, stateful: [], hydration: [] });
});

for (const [item, expected] of [
  ['{}', []],
  ['{ product: string; }', ['product:string']],
  ['{ a: string, b: number; c: boolean }', ['a:string', 'b:number', 'c:boolean']],
  ['{\n  /** What; was: ordered */\n  product: string // , x\n  amount?: number\r\n  tags: string[];\n\n}', ['product:string', 'amount?:number', 'tags:string[]']],
  ['{ readonly a: readonly number[]; readonly: boolean; $b_1 ? : boolean [ ] }', ['a:number[]', 'readonly:boolean', '$b_1?:boolean[]']],
  ['{ größe: number }', ['größe:number']],
] as [string, string[]][]) {
  test(`reads the item ${JSON.stringify(item)}`, async (t) => {
    const dir = project(t, app('orders: Orders, rooms: Rooms'), { ...both, 'orders.ts': data('Orders', item) });
    await new Fixtures(t).configure(dir);
    const fields = wiring(dir).stateful.find(({ name }) => name === 'Orders')?.fields ?? [];
    assert.deepEqual(fields.map(({ name, type, list, optional }) => `${name}${optional ? '?' : ''}:${type}${list ? '[]' : ''}`), expected);
  });
}

for (const [item, expected] of [
  ["{ a: string; status: 'open' | 'closed' }", /Orders cannot have "status: 'open' \| 'closed'" in its items/],
  ['{ a: string | null }', /cannot have "a: string \| null"/],
  ['{ a: string\n  | null }', /cannot have "\| null"/],
  ['{ a: Date }', /cannot have "a: Date"/],
  ['{ a: strings }', /cannot have "a: strings"/],
  ['{ a: string[][] }', /cannot have "a: string\[\]\[\]"/],
  ['{ a: { b: string } }', /cannot have "a: \{ b: string \}"/],
  ['{ a(): string }', /cannot have "a\(\): string"/],
  ['{ [key: string]: string }', /cannot have "\[key: string\]: string"/],
  ["{ 'a-b': string }", /cannot have "'a-b': string"/],
  ['{ a }', /cannot have "a"/],
  ['{ id: string }', /cannot have a field "id" in its items, because that is added to every item/],
  ['{ user?: string }', /cannot have a field "user"/],
  ['{ a: string; a: number }', /has the field "a" more than once/],
  ['Order', /must describe its items between braces/],
  ['{ a: string }[]', /must describe its items between braces/],
  ['{ a: string } & { b: string }', /cannot have|must describe/],
] as [string, RegExp][]) {
  test(`rejects the item ${JSON.stringify(item)}`, async (t) => {
    const dir = project(t, app('orders: Orders, rooms: Rooms'), { ...both, 'orders.ts': data('Orders', item) });
    await assert.rejects(new Fixtures(t).configure(dir), expected);
    assert.throws(() => wiring(dir), expected);
  });
}

for (const [parameters, imports] of [
  ['orders: Orders, rooms: Rooms,'],
  ['\n    // the orders: Orders\n    orders: Orders, /* , */\n    rooms: Rooms,\n  '],
  ['{ pathUrl }: Mount, orders: Orders, rooms: Rooms'],
  ['orders: O, rooms: Rooms', "import { type Orders as O } from './orders.ts';\nimport type { Rooms } from './rooms.ts';"],
] as [string, string?][]) {
  test(`accepts the constructor parameters (${parameters})`, async (t) => {
    const dir = project(t, app(parameters, imports));
    await new Fixtures(t).configure(dir);
    assert.deepEqual(wiring(dir).app.takes.filter((name) => name !== 'Mount'), ['Orders', 'Rooms']);
  });
}

for (const [parameters, expected, imports] of [
  ['orders: Orders', /\.\/src\/app\.ts: App must take Rooms in its constructor, because Rooms extends Stateful/],
  ['orders: Orders, rooms: Rooms, other: Orders', /App takes Orders more than once/],
  ['orders: Orders, rooms: Rooms, a: Mount, b: Mount', /App takes Mount more than once/],
  ['orders: Orders, rooms: Stateful<{ size: number }>', /cannot take "rooms: Stateful<\{ size: number \}>"/],
  ['orders: Orders, rooms: Rooms, name: string', /cannot take "name: string"/],
  ['orders: Orders, rooms: Rooms, cache: Map<string, Map<string, number>> = new Map()', /cannot take "cache: Map<string, Map<string, number>> = new Map\(\)"/],
  ['orders: Orders, rooms: Rooms, make: (a: string, b: string) => void', /cannot take "make: \(a: string, b: string\) => void"/],
  ['orders: Orders, rooms?: Rooms', /cannot take "rooms\?: Rooms"/],
  ['orders: Orders, ...rooms: Rooms[]', /cannot take "\.\.\.rooms: Rooms\[\]"/],
  ['orders: Orders, rooms: Rooms | undefined', /cannot take "rooms: Rooms \| undefined"/],
  ['orders: Orders, rooms', /cannot take "rooms"/],
  ['orders: Orders, rooms: Rooms', /cannot take "rooms: Rooms"/, "import type { Orders } from './orders.ts';"],
  ['orders: Orders, rooms: Rooms', /cannot take "rooms: Rooms"/, "import type { Orders } from './orders.ts';\nimport type { Rooms } from 'rooms.ts';"],
  ['orders: Orders, rooms: Rooms', /cannot take "rooms: Rooms"/, "import type { Orders, Rooms } from './orders.ts';"],
] as [string, RegExp, string?][]) {
  test(`rejects the constructor parameters (${parameters})${imports === undefined ? '' : ` with ${imports}`}`, async (t) => {
    const dir = project(t, app(parameters, imports));
    await assert.rejects(new Fixtures(t).configure(dir), expected);
    assert.throws(() => wiring(dir), expected);
  });
}

for (const [source, expected] of [
  [data('Orders').replace('export ', ''), /\.\/src\/orders\.ts: Orders extends Stateful, so it must be exported/],
  [data('Orders').replace('export ', 'export default '), /must be exported, with "export interface"/],
  [data('Orders').replace('{}', '{ count(): number }'), /Orders cannot have members of its own/],
  [data('Orders').replace(' {}', ', Iterable<string> {}'), /Orders can only extend Stateful/],
  [data('Orders').replace(/<.*>/, ''), /must describe its items between braces/],
  [data('Rooms'), /\.\/src\/rooms\.ts: Rooms extends Stateful, and so does the one in \.\/src\/orders\.ts/],
  [data('Orders') + data('Orders').slice(contract.length), /Orders extends Stateful, and so does the one in/],
  [data('Logger'), /Logger extends Stateful, so it cannot have the name of an interface in config\//],
  [`${data('Orders')}export class Kept implements Orders {}`, /\.\/src\/orders\.ts: Kept cannot implement Orders, because the root does/],
  [`${data('Orders')}class Kept implements Stateful<{ a: string }> {}`, /Kept cannot implement Stateful/],
  [`${data('Orders')}const kept = class extends Map<string, { a: string }> implements Iterable<string>, Stateful<{ a: string }> {};`, /a class cannot implement Stateful/],
] as [string, RegExp][]) {
  test(`rejects: ${source.slice(contract.length).trim()}`, async (t) => {
    await assert.rejects(new Fixtures(t).configure(project(t, app('orders: Orders, rooms: Rooms'), { ...both, 'orders.ts': source })), expected);
  });
}

test('several interfaces can be in one file', async (t) => {
  const entry = app('orders: Orders, rooms: Rooms', "import type { Orders, Rooms } from './data.ts';");
  const dir = project(t, entry, { 'data.ts': data('Orders') + data('Rooms').slice(contract.length) });
  await new Fixtures(t).configure(dir);
  assert.deepEqual(wiring(dir).stateful.map(({ name }) => name), ['Orders', 'Rooms']);
});

test('data cannot be described in the file of the app', async (t) => {
  const entry = `${app('orders: Orders', '')}export interface Orders extends Stateful<{ product: string }> {}\n`;
  await assert.rejects(new Fixtures(t).configure(project(t, entry, {})), /"export interface Orders.*" is not allowed/);
});

test('rejects an app that keeps its own data', async (t) => {
  const entry = app('').replace('implements Bootstrap {', 'implements Bootstrap, Stateful<{ product: string }> {');
  await assert.rejects(new Fixtures(t).configure(project(t, entry, {})), /App cannot implement Stateful/);
});

test('rejects an app that extends another class without its own constructor', async (t) => {
  const entry = app('').replace('App implements', 'App extends Base implements').replace('constructor() {}', '');
  await assert.rejects(new Fixtures(t).configure(project(t, entry, {})), /extends a class, so it needs a constructor of its own/);
});

test('an interface or class with another Stateful is the project\'s own business', async (t) => {
  const source = "import type { Stateful } from './mine.ts';\ninterface Mine extends Stateful<Date> { x: 1 }\nclass Own implements Stateful, Mine {}\nexport const own = { class: new Own(), interface: 1 };";
  const dir = project(t, app('orders: Orders, rooms: Rooms'), { ...both, 'own.ts': source });
  await new Fixtures(t).configure(dir);
  assert.equal(wiring(dir).stateful.length, 2);
});

test('ignores test files, which can have a stand-in for the data', async (t) => {
  const source = "import type { Orders } from './orders.ts';\nclass Fake implements Orders {}";
  await new Fixtures(t).configure(project(t, app('orders: Orders, rooms: Rooms'), { ...both, 'app.test.ts': source }));
});
