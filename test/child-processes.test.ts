import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { check, startTestRoot, wiring } from '../pnpmfile.ts';
import { TestProgramList } from '../src/testing/test-program-list.ts';
import { TestProgramWatcher } from '../src/testing/test-program-watcher.ts';
import { Fixtures } from './fixtures.ts';

const windows = process.platform === 'win32';
const canWatch = windows && process.getBuiltinModule('node:ffi') !== undefined;
const builds = "import type { Folder } from '../config/folder.ts';\nexport interface Builds extends Folder {}\n";
const programs = (list: string): string => `import type { ChildProcesses } from '../config/child-processes.ts';\nexport interface Programs extends ChildProcesses${list} {}\n`;
const app = (parameters = 'programs: Programs, builds: Builds', body = 'return new Response();'): string => `import type { Bootstrap } from '../config/bootstrap.ts';
import type { ChildProcesses } from '../config/child-processes.ts';
import type { Builds } from './builds.ts';
import type { Programs } from './programs.ts';
export class App implements Bootstrap {
  #values;
  constructor(${parameters}) { this.#values = [${parameters.replaceAll(/: \w+(?:<.*?>)?/g, '')}]; }
  async handle(context) { ${body} }
}
`;

const project = (t: TestContext, list: string, entry = app(), manifest: object = {}): string => {
  const dir = new Fixtures(t).project({ dependencies: { '@example/python': '1.0.0', tool: '1.0.0' }, ...manifest }, entry);
  writeFileSync(join(dir, 'src/builds.ts'), builds);
  writeFileSync(join(dir, 'src/programs.ts'), programs(list));
  return dir;
};

test('tells the root which programs an app may start', async (t) => {
  const dir = project(t, `<
  | 'package:@example/python/python.exe' // it's "one" | 'of'
  | "package:tool/" /* | 'package:no/no.exe' */
  | 'package:tool/bin/'
  | 'folder:Builds/*/engine.exe'
>`);
  await new Fixtures(t).configure(dir);
  assert.deepEqual(check(dir), []);
  const found = wiring(dir);
  assert.deepEqual(found.app.takes, ['Programs', 'Builds']);
  assert.deepEqual(found.childProcesses, {
    name: 'Programs',
    file: 'src/programs.ts',
    programs: [
      { from: 'package', name: '@example/python', path: 'python.exe' },
      { from: 'package', name: 'tool', path: '' },
      { from: 'package', name: 'tool', path: 'bin/' },
      { from: 'folder', name: 'Builds', path: '*/engine.exe' },
    ],
  });
});

const unreadable = /\.\/src\/programs\.ts: Programs must name its programs with fixed texts/;
for (const list of [
  '', '<>', '<string>', "<''>", '<`package:tool/a.exe`>', "<'package:tool/a.exe' | string>", "<'package:tool/a.exe' | >", "<'package:tool/a.exe' & 'b'>",
  "<'a.exe'>", "<'cmd.exe'>", "<'system:cmd.exe'>", "<'C:/Windows/System32/cmd.exe'>", "<'package:tool'>", "<'package:@example/python'>", "<'package:../tool/a.exe'>",
  "<'package:tool/../a.exe'>", "<'package:tool/./a.exe'>", "<'package:tool//a.exe'>", "<'package:tool//'>", "<'package:tool/a\\\\b.exe'>", "<'package:tool/a.exe '>", "<'package:tool/a.exe:b'>",
  "<'folder:Builds'>", "<'folder:Builds/**'>", "<'folder:Builds/**/a.exe'>", "<'folder:Builds/a?.exe'>", "<'Package:tool/a.exe'>", "<' package:tool/a.exe'>",
]) {
  test(`rejects ChildProcesses${list}`, async (t) => {
    const dir = project(t, list);
    await assert.rejects(new Fixtures(t).configure(dir), unreadable);
    assert.ok(check(dir).some((problem) => unreadable.test(problem)));
    assert.throws(() => wiring(dir), unreadable);
  });
}

const one = "<'package:tool/a.exe'>";
for (const [name, list, expected, entry, manifest] of [
  ['a package that the app does not depend on', "<'package:other/a.exe'>", /Programs names "package:other\/a\.exe", so other must be in "dependencies"/],
  ['a package that is only needed for development', one, /so tool must be in "dependencies"/, app(), { dependencies: {}, devDependencies: { tool: '1.0.0' } }],
  ['a folder that the app does not have', "<'folder:Other/a.exe'>", /Programs names "folder:Other\/a\.exe", so the package also needs an interface Other that extends Folder/],
  ['an interface that is not a folder', "<'folder:Programs/a.exe'>", /needs an interface Programs that extends Folder/],
  ['two interfaces', `${one} {}\nexport interface More extends ChildProcesses${one}`, /More extends ChildProcesses, and so does Programs in \.\/src\/programs\.ts; a package can only have one/],
  ['an interface that the constructor does not take', one, /App must take Programs in its constructor/, app('builds: Builds')],
  ['a constructor that takes it directly', one, /cannot take "a: ChildProcesses<'package:tool\/a\.exe'>".*UserFiles, SharedUserFiles or ChildProcesses/, app(`builds: Builds, programs: Programs, a: ChildProcesses${one}`)],
  ['a class that implements it', `${one} {}\nclass Own implements ChildProcesses${one}`, /Own cannot implement ChildProcesses, because the root does/],
] as [string, string, RegExp, string?, object?][]) {
  test(`rejects ${name}`, async (t) => {
    const dir = project(t, list, entry, manifest);
    await assert.rejects(new Fixtures(t).configure(dir), expected);
    assert.ok(check(dir).some((problem) => expected.test(problem)));
  });
}

test('an app that does not ask has no programs', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  await fixtures.configure(dir);
  assert.equal('childProcesses' in wiring(dir), false);
});

for (const [path, yes, no] of [
  ['a.exe', ['a.exe'], ['b.exe', 'x/a.exe', 'a.exe/b.exe', '../a.exe', '../other/a.exe', 'axexe']],
  ['', ['a.exe', 'x/y/a.exe'], ['../a.exe', '../place-2/a.exe', '.']],
  ['bin/', ['bin/a.exe', 'bin/x/a.exe'], ['a.exe', 'bin', 'bin2/a.exe', 'x/bin/a.exe']],
  ['*/a-*.exe', ['x/a-1.exe', 'y/a-.exe'], ['a-1.exe', 'x/y/a-1.exe', 'x/a-1/b.exe', 'x/b-1.exe']],
] as [string, string[], string[]][]) {
  test(`"${path}" names the right programs`, (t) => {
    const dir = join(new Fixtures(t).temporaryDir(), 'place');
    mkdirSync(dir);
    const list = new TestProgramList([{ dir, path }], false);
    for (const name of yes) assert.ok(list.has(join(dir, name)), name);
    for (const name of no) assert.ok(!list.has(join(dir, name)), name);
  });
}

test('follows links to packages, and only ignores case where the system does', (t) => {
  const dir = new Fixtures(t).temporaryDir();
  mkdirSync(join(dir, 'store'));
  writeFileSync(join(dir, 'store/a.exe'), '');
  symlinkSync(join(dir, 'store'), join(dir, 'link'), 'junction');
  const place = { dir: join(dir, 'link'), path: 'A.exe' };
  assert.ok(new TestProgramList([place], true).has(join(dir, 'store/a.exe')));
  assert.ok(!new TestProgramList([place], false).has(join(dir, 'store/a.exe')));
  // A program that is gone already.
  assert.ok(new TestProgramList([{ dir: join(dir, 'store'), path: 'x/b.exe' }], false).has(join(dir, 'link/x/b.exe')));
});

test('says once that it cannot watch, and goes on', async () => {
  const warnings: string[] = [];
  const quiet = { warn: (text: string) => warnings.push(text) } as unknown as Console;
  const none = new TestProgramList([], false);
  const watchers = [new TestProgramWatcher(quiet, 'linux', process.pid, none), new TestProgramWatcher(quiet, 'win32', 0, none)];
  for (const watcher of watchers) {
    await watcher.start(none);
    await watcher.stop();
  }
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /cannot watch which programs the apps start.*not on linux/);
  assert.match(warnings[1], /cannot watch which programs the apps start.*Error/);
});

/** Starts what the query says, and answers with how it ended and what it wrote. */
const starter = app('programs: Programs, builds: Builds', `
    const { spawnSync } = await import('node:child_process');
    const { program, args } = await context.request.json();
    const { status, stdout } = spawnSync(program, args, { encoding: 'utf8', windowsHide: true });
    return Response.json({ status, stdout, frozen: Object.isFrozen(this.#values[0]) });`);

test('warns about programs that no app names, also when another program starts them', { skip: !canWatch && 'needs Windows and node:ffi' }, async (t) => {
  const dir = project(t, "<'package:tool/bin/'>", starter);
  await new Fixtures(t).configure(dir);
  const system = join(process.env.SystemRoot ?? '', 'System32');
  const copy = (from: string, to: string): string => {
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(join(system, from), to);
    return to;
  };
  // As pnpm does it: a link to where the package really is.
  const store = join(dir, 'node_modules/.pnpm/tool');
  copy('where.exe', join(store, 'bin/where.exe'));
  copy('cmd.exe', join(store, 'bin/shell.exe'));
  symlinkSync(store, join(dir, 'node_modules/tool'), 'junction');
  const other = copy('where.exe', join(dir, 'other/bin/where.exe'));
  const warn = t.mock.method(console, 'warn', () => undefined);
  const root = await startTestRoot({ projects: [dir], port: 0, identity: { user: 'u', email: 'u@example.test' }, dataDir: join(dir, 'data'), clear: false, freshInstances: true });
  t.after(() => root.close());
  const start = async (program: string, ...args: string[]) => (await fetch(new URL('/demo/', root.origin), { method: 'POST', body: JSON.stringify({ program, args }) })).json() as Promise<{ status: number; stdout: string; frozen: boolean }>;

  const named = await start(join(dir, 'node_modules/tool/bin/where.exe'), 'cmd.exe');
  assert.deepEqual([named.status, named.frozen], [0, true]);
  assert.match(named.stdout, /cmd\.exe/i);
  // The same name in another place, twice, and one that a named program starts.
  for (let i = 0; i < 2; i++) assert.equal((await start(other, 'cmd.exe')).status, 0);
  assert.equal((await start(join(store, 'bin/shell.exe'), '/d', '/c', join(system, 'hostname.exe'))).status, 0);
  await root.close();
  const warned = warn.mock.calls.map(({ arguments: [text] }) => String(text).toLowerCase());
  assert.equal(warned.length, 2, warned.join('\n'));
  assert.ok(warned[0].includes('\\other\\bin\\where.exe was started, and no app names it'), warned[0]);
  assert.ok(warned[1].includes('\\system32\\hostname.exe was started'), warned[1]);
});
