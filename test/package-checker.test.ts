import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { check } from '../pnpmfile.ts';
import { ContractVersion } from '../src/contract-version.ts';
import { Fixtures } from './fixtures.ts';

const snapshot = (dir: string): string[] => readdirSync(dir, { recursive: true, encoding: 'utf8' })
  .sort()
  .map((name) => (existsSync(join(dir, name, '.')) ? name : `${name}\n${readFileSync(join(dir, name), 'utf8')}`));

/** A configured project with what pnpm leaves out when it packs removed. */
const published = async (fixtures: Fixtures): Promise<string> => {
  const dir = fixtures.project();
  await fixtures.configure(dir);
  const { packageManager: _packageManager, ...manifest } = fixtures.manifest(dir);
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest));
  for (const name of ['.npmrc', 'pnpm-workspace.yaml']) rmSync(join(dir, name));
  return dir;
};

test('accepts a published package and leaves it unchanged', async (t) => {
  const dir = await published(new Fixtures(t));
  const before = snapshot(dir);
  assert.deepEqual(check(dir), []);
  assert.deepEqual(snapshot(dir), before);
});

for (const [name, expected, change] of [
  ['no package.json', /package\.json/, (dir) => rmSync(join(dir, 'package.json'))],
  ['no src', /no class in src\/ implements Bootstrap/, (dir) => rmSync(join(dir, 'src'), { recursive: true })],
  ['no config', /record of the applied contract is missing[^]*config\/bootstrap\.ts is missing/, (dir) => rmSync(join(dir, 'config'), { recursive: true })],
  ['a damaged record', /is damaged/, (dir) => writeFileSync(join(dir, 'config/cf-infra.json'), '{')],
  ['an edited interface', /config\/logger\.ts was changed/, (dir) => writeFileSync(join(dir, 'config/logger.ts'), 'export interface Logger {}')],
  ['Cloudflare code', /cloudflare:workers/, (dir) => writeFileSync(join(dir, 'src/env.ts'), "import 'cloudflare:workers';")],
] as [string, RegExp, (dir: string) => void][]) {
  test(`reports a published package with ${name}, without changing it`, async (t) => {
    const dir = await published(new Fixtures(t));
    change(dir);
    const before = snapshot(dir);
    assert.match(check(dir).join('\n'), expected);
    assert.deepEqual(snapshot(dir), before);
  });
}

for (const [fields, expected] of [
  [{ exports: { './bootstrap': './src/other.ts' } }, /"exports"/],
  [{ exports: undefined }, /"exports"/],
  [{ type: undefined }, /"type"/],
  [{ bin: './src/app.ts' }, /"bin"/],
  [{ cfInfra: undefined }, /does not say which contract version/],
  [{ cfInfra: { contract: '99.0.0' } }, /was made for contract 99\.0\.0/],
  [{ cfInfra: 'x' }, /does not say which contract version/],
] as [object, RegExp][]) {
  test(`reports a published package with ${JSON.stringify(fields)}`, async (t) => {
    const fixtures = new Fixtures(t);
    const dir = await published(fixtures);
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...fixtures.manifest(dir), ...fields }));
    assert.match(check(dir).join('\n'), expected);
  });
}

test('accepts the interface texts of an older compatible version', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = await published(fixtures);
  const source = fixtures.nextVersion();
  const version = fixtures.manifest(source).version.split('.');
  const next = [...version.slice(0, 2), Number(version[2]) + 1].join('.');
  writeFileSync(join(source, 'package.json'), JSON.stringify({ ...fixtures.manifest(source), version: next }));
  const later = await import(pathToFileURL(join(source, 'pnpmfile.ts')).href);
  assert.deepEqual(later.check(dir), []);
  writeFileSync(join(dir, 'config/logger.ts'), 'edited');
  assert.deepEqual(later.check(dir), ['config/logger.ts was changed']);
});

test('only older versions without a breaking change in between are compatible', () => {
  const versions = new ContractVersion();
  for (const [own, other] of [['0.2.1', '0.2.1'], ['0.2.1', '0.2.0'], ['1.2.0', '1.1.9'], ['1.0.0', '1.0.0']]) {
    assert.equal(versions.problem(own, other), undefined, `${own} and ${other}`);
  }
  for (const [own, other] of [['0.2.1', '0.2.2'], ['0.2.1', '0.1.9'], ['0.2.1', '0.3.0'], ['1.2.0', '1.3.0'], ['1.2.0', '2.0.0'], ['2.0.0', '1.9.9'], ['1.0.0', '0.9.0'], ['1.0.0', 'x'], ['1.0.0', null]]) {
    assert.equal(typeof versions.problem(own as string, other), 'string', `${own} and ${other}`);
  }
});
