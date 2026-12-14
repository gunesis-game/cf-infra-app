import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { check, wiring } from '../pnpmfile.ts';
import { Fixtures } from './fixtures.ts';

const contract = `import type { Hydration } from '../config/hydration.ts';
import type { Mount } from '../config/mount.ts';
import type { StateStore } from '../config/state-store.ts';
import type { Stateful } from '../config/stateful.ts';
`;
const game = `${contract}export interface Game extends Stateful<{ turn: string }> {}\n`;
const imports = `${contract}import type { Game } from './game.ts';\n`;
const saved = (argument = 'Game', name = 'SavedGame'): string => `${imports}export interface ${name} extends Hydration<${argument}> {}\n`;
const app = (parameters = 'game: Game, savedGame: SavedGame', more = "import type { SavedGame } from './saved-game.ts';\n"): string => `import type { Bootstrap } from '../config/bootstrap.ts';
${imports}${more}export class App implements Bootstrap {
  constructor(${parameters}) {}
  async handle() { return new Response(); }
}
`;

const project = (t: TestContext, sources: Record<string, string> = {}, entry: string = app()): string => {
  const dir = new Fixtures(t).project({}, entry);
  for (const [name, text] of Object.entries({ 'game.ts': game, 'saved-game.ts': saved(), ...sources })) writeFileSync(join(dir, 'src', name), text);
  return dir;
};

test('tells the root which data to bring back', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = project(t, {}, app('savedGame: SavedGame, mount: Mount, game: Game'));
  await fixtures.configure(dir);
  assert.deepEqual(check(dir), []);
  assert.deepEqual(wiring(dir), {
    app: { name: 'App', file: 'src/app.ts', takes: ['SavedGame', 'Mount', 'Game'] },
    stateful: [{ name: 'Game', file: 'src/game.ts', fields: [{ name: 'turn', type: 'string', list: false, optional: false }] }],
    hydration: [{ name: 'SavedGame', file: 'src/saved-game.ts', stateful: 'Game' }],
  });
});

for (const [what, source] of [
  ['under another name', saved('\n  G // the, game\n').replace('{ Game }', '{ Game as G }').replace('{ Hydration }', '{ Hydration as Back }').replace('extends Hydration', 'extends Back')],
  ['from the same file', `${contract}export interface SavedGame extends Hydration<Game> {}\n${game.slice(contract.length)}`],
]) {
  test(`can name data ${what}`, async (t) => {
    const same = what === 'from the same file';
    const sources = same ? { 'game.ts': source, 'saved-game.ts': '' } : { 'saved-game.ts': source };
    const entry = same ? app(undefined, "import type { SavedGame } from './game.ts';\n") : app();
    const dir = project(t, sources, entry);
    await new Fixtures(t).configure(dir);
    assert.deepEqual(wiring(dir).hydration.map(({ name, stateful }) => [name, stateful]), [['SavedGame', 'Game']]);
  });
}

for (const [source, expected] of [
  [saved('Other'), /\.\/src\/saved-game\.ts: SavedGame cannot bring back "Other"; it must name one interface of this package that extends Stateful/],
  [saved('Game, Game'), /cannot bring back "Game, Game"/],
  [saved('Game | Other'), /cannot bring back "Game \| Other"/],
  [saved('Game[]'), /cannot bring back "Game\[\]"/],
  [saved('Stateful<{ turn: string }>'), /cannot bring back "Stateful<\{ turn: string \}>"/],
  [saved('{ turn: string }'), /cannot bring back "\{ turn: string \}"/],
  [saved('Mount'), /cannot bring back "Mount"/],
  [saved('SavedGame'), /cannot bring back "SavedGame"/],
  [saved().replace('./game.ts', './other.ts'), /cannot bring back "Game"/],
  [saved().replace('./game.ts', 'game'), /cannot bring back "Game"/],
  [saved().replace('<Game>', ''), /cannot bring back ""/],
  [saved().replace('export interface', 'interface'), /SavedGame extends Hydration, so it must be exported/],
  [saved().replace('> {}', '> { x: 1 }'), /SavedGame cannot have members of its own.*name the data that it brings back in Hydration<\.\.\.>/],
  [saved().replace('> {}', '>, Iterable<string> {}'), /SavedGame can only extend Hydration/],
  [`${saved()}export interface Again extends Hydration<Game> {}`, /Again brings back Game, and so does SavedGame in \.\/src\/saved-game\.ts; one is enough/],
  [saved('Game', 'Mount'), /Mount extends Hydration, so it cannot have the name of an interface in config\//],
  [saved('Game', 'Game').replace('{ Game }', '{ Game as G }').replace('<Game>', '<G>'), /Game extends Hydration, but the one in \.\/src\/game\.ts extends Stateful; give each its own name/],
  [`${saved()}class Own implements SavedGame {}`, /Own cannot implement SavedGame, because the root does; name the data to bring back in an interface that extends Hydration/],
  [`${saved()}class Own implements Hydration<Game> {}`, /Own cannot implement Hydration, because the root does/],
] as [string, RegExp][]) {
  test(`rejects: ${source.slice(contract.length).trim()}`, async (t) => {
    const dir = project(t, { 'saved-game.ts': source });
    await assert.rejects(new Fixtures(t).configure(dir), expected);
    assert.throws(() => wiring(dir), expected);
  });
}

for (const [parameters, expected] of [
  ['game: Game', /App must take SavedGame in its constructor, because SavedGame extends Hydration/],
  ['savedGame: SavedGame', /App must take Game in its constructor/],
  ['game: Game, a: SavedGame, b: SavedGame', /App takes SavedGame more than once/],
  ['game: Game, savedGame: Hydration<Game>', /App cannot take "savedGame: Hydration<Game>".*Stateful, Hydration or StateStore/],
] as [string, RegExp][]) {
  test(`rejects the constructor parameters (${parameters}) of an app that gets data back`, async (t) => {
    await assert.rejects(new Fixtures(t).configure(project(t, {}, app(parameters))), expected);
  });
}

test('the state keeper can get its own data back too', async (t) => {
  const entry = app('files: Files, game: Game, savedGame: SavedGame', "import type { SavedGame } from './saved-game.ts';\nimport type { Files } from './files.ts';\n")
    .replace('{ Bootstrap }', '{ HubChannel }').replace('bootstrap.ts', 'hub-channel.ts').replace('implements Bootstrap', 'implements HubChannel');
  const dir = project(t, { 'files.ts': `${contract}export interface Files extends StateStore<{}> {}\n` }, entry);
  await new Fixtures(t).configure(dir);
  assert.equal(wiring(dir).stateStore?.name, 'Files');
  assert.equal(wiring(dir).hydration[0].stateful, 'Game');
});

test('another Hydration, or a stand-in in a test, is the project\'s own business', async (t) => {
  const dir = project(t, {
    'saved-game.ts': `${saved('Date').replace('../config/hydration.ts', './own.ts')}class Own implements Hydration {}\n`,
    'fake.test.ts': `${imports}class Fake implements Hydration<Game> {}\n`,
  }, app('game: Game', ''));
  await new Fixtures(t).configure(dir);
  assert.deepEqual(wiring(dir).hydration, []);
});
