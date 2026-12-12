import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { NpmrcSettings } from '../src/npmrc-settings.ts';
import { ReleaseBuilder } from '../src/release/release-builder.ts';
import { TextFiles } from '../src/text-files.ts';
import { Fixtures } from './fixtures.ts';

const files = new TextFiles();
const packageDir = join(import.meta.dirname, '..');

test('the built package configures projects exactly like the source', async (t) => {
  const fixtures = new Fixtures(t);
  const output = fixtures.temporaryDir();
  writeFileSync(join(output, 'stale.mjs'), '');
  new ReleaseBuilder(files, new NpmrcSettings(files, packageDir), packageDir, output).build();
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
  new ReleaseBuilder(files, new NpmrcSettings(files, packageDir), packageDir, output).build();
  const own = fixtures.manifest(packageDir);
  const built = fixtures.manifest(output);
  assert.equal(built.name, own.name);
  assert.ok(built.files.includes('npmrc') && existsSync(join(output, 'npmrc')));
  assert.equal(built.private, undefined);
  assert.equal(built.scripts, undefined);
  const { hooks } = await import(pathToFileURL(join(output, '.pnpmfile.mjs')).href);
  assert.deepEqual(hooks.beforePacking({ name: 'x' }), { name: 'x', packageManager: own.packageManager });
});

for (const [change, message] of [
  [{ name: 'cf-infra-app' }, /only loads plugins named/],
  [{ version: undefined }, /no version/],
  [{ dependencies: { a: '1.0.0' } }, /must not have dependencies/],
] as const) {
  test(`refuses to build with ${JSON.stringify(change)}`, (t) => {
    const fixtures = new Fixtures(t);
    const source = fixtures.nextVersion();
    writeFileSync(join(source, 'package.json'), JSON.stringify({ ...fixtures.manifest(source), ...change }));
    assert.throws(() => new ReleaseBuilder(files, new NpmrcSettings(files, source), source, join(source, 'dist')).build(), message);
  });
}
