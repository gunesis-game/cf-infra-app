import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { NpmrcSettings } from '../src/npmrc-settings.ts';
import { ReleaseAge } from '../src/release/release-age.ts';
import { ReleaseBuilder } from '../src/release/release-builder.ts';
import { TextFiles } from '../src/text-files.ts';
import { WorkspaceSettings } from '../src/workspace-settings.ts';
import { Fixtures } from './fixtures.ts';

const files = new TextFiles();
const packageDir = join(import.meta.dirname, '..');
const build = (source: string, output: string, request: typeof fetch): Promise<void> => new ReleaseBuilder(
  files,
  new NpmrcSettings(files, source),
  new WorkspaceSettings(files, source, 'pnpm-workspace.yaml', []),
  new ReleaseAge('https://registry.test', request),
  source,
  output,
).build();
const pinned = JSON.parse(files.read(join(packageDir, 'package.json'))).packageManager.slice('pnpm@'.length);
const old: typeof fetch = async () => Response.json({ time: { [pinned]: '2020-01-01T00:00:00.000Z' } });

test('the built package configures projects exactly like the source', async (t) => {
  const fixtures = new Fixtures(t);
  const output = fixtures.temporaryDir();
  writeFileSync(join(output, 'stale.mjs'), '');
  await build(packageDir, output, old);
  assert.equal(existsSync(join(output, 'stale.mjs')), false);
  assert.equal(existsSync(join(output, 'src/release')), false);

  const [fromSource, fromBuild] = [fixtures.project(), fixtures.project()];
  await fixtures.configure(fromSource);
  await fixtures.configure(fromBuild, output);
  for (const name of ['package.json', 'pnpm-workspace.yaml', '.npmrc', ...readdirSync(join(fromSource, 'config')).map((file) => `config/${file}`)]) {
    assert.equal(readFileSync(join(fromBuild, name), 'utf8'), readFileSync(join(fromSource, name), 'utf8'), name);
  }
});

test('the built package is publishable and keeps packageManager when packed', async (t) => {
  const fixtures = new Fixtures(t);
  const output = fixtures.temporaryDir();
  await build(packageDir, output, old);
  const own = fixtures.manifest(packageDir);
  const built = fixtures.manifest(output);
  assert.equal(built.name, own.name);
  assert.ok(built.files.includes('npmrc') && existsSync(join(output, 'npmrc')));
  assert.equal(built.private, undefined);
  assert.equal(built.scripts, undefined);
  assert.deepEqual(built.publishConfig, { registry: 'https://npm.pkg.github.com', access: 'public' });
  const { hooks } = await import(pathToFileURL(join(output, '.pnpmfile.mjs')).href);
  assert.deepEqual(hooks.beforePacking({ name: 'x' }), { name: 'x', packageManager: own.packageManager });
});

for (const [change, message] of [
  [{ name: 'cf-infra-app' }, /only loads plugins named/],
  [{ version: undefined }, /no version/],
  [{ dependencies: { a: '1.0.0' } }, /must not have dependencies/],
] as const) {
  test(`refuses to build with ${JSON.stringify(change)}`, async (t) => {
    const fixtures = new Fixtures(t);
    const source = fixtures.nextVersion();
    writeFileSync(join(source, 'package.json'), JSON.stringify({ ...fixtures.manifest(source), ...change }));
    await assert.rejects(build(source, join(source, 'dist'), old), message);
  });
}

test('refuses to build while projects would be blocked by the age of the pnpm version', async (t) => {
  const fixtures = new Fixtures(t);
  const output = fixtures.temporaryDir();
  const published = (minutes: number): typeof fetch => async (url) => {
    assert.equal(url, 'https://registry.test/pnpm');
    return Response.json({ time: { [pinned]: new Date(Date.now() - minutes * 60_000).toISOString() } });
  };
  await assert.rejects(build(packageDir, output, published(10079)), /minimumReleaseAge blocks in every configured project/);
  assert.deepEqual(readdirSync(output), []);
  await build(packageDir, output, published(10081));
  await assert.rejects(build(packageDir, output, async () => Response.json({ time: {} })), /does not know when/);
  await assert.rejects(build(packageDir, output, async () => new Response('', { status: 503 })), /returned 503/);
});

test('the built package runs a project in the test root', async (t) => {
  const fixtures = new Fixtures(t);
  const output = fixtures.temporaryDir();
  await build(packageDir, output, old);
  const dir = fixtures.project();
  await fixtures.configure(dir, output);
  const { startTestRoot } = await import(pathToFileURL(join(output, 'pnpmfile.mjs')).href);
  const identity = { user: 'u', email: 'u@example.test' };
  const root = await startTestRoot({ projects: [dir], port: 0, identity, dataDir: fixtures.temporaryDir(), clear: false, freshInstances: false });
  t.after(() => root.close());
  assert.equal(await (await fetch(`${root.origin}/demo/`)).text(), 'export const x = {');
});
