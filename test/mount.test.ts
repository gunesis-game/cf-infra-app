import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { check } from '../pnpmfile.ts';
import { MountChecker } from '../src/mount-checker.ts';
import { Fixtures } from './fixtures.ts';

const mount = new MountChecker('cfInfra');

for (const pathUrl of ['https://app.invalid/', 'https://app.invalid/notes/', 'http://Real.example:8080/a/b%20c/', 'https://[::1]/a/']) {
  for (const state of ['stateless', 'stateful']) {
    test(`accepts ${pathUrl} as ${state}`, () => assert.deepEqual(mount.check({ pathUrl, state }), []));
  }
}

for (const [pathUrl, expected] of [
  [undefined, /pathUrl" in package\.json is missing/],
  [null, /not a valid URL/],
  [['https://app.invalid/'], /not a valid URL/],
  ['', /not a valid URL/],
  ['/notes/', /not a valid URL/],
  ['ftp://app.invalid/notes/', /not a valid URL/],
  ['https:///notes/', /not a valid URL/],
  ['https://a b/notes/', /not a valid URL/],
  [' https://app.invalid/notes/', /not a valid URL/],
  ['https://app.invalid', /does not end in "\/"/],
  ['https://app.invalid/notes', /does not end in "\/"/],
  ['https://app.invalid/notes/ ', /does not end in "\/"/],
  ['https://me@app.invalid/notes/', /user name or password/],
  ['https://:secret@app.invalid/notes/', /user name or password/],
  ['https://app.invalid/notes/?a=1', /query or fragment/],
  ['https://app.invalid/notes/?', /query or fragment/],
  ['https://app.invalid/notes/#top', /query or fragment/],
  ['https://app.invalid/a/../b/', /would become "\/b\/"/],
  ['https://app.invalid/a b/', /would become "\/a%20b\/"/],
  ['https://app.invalid\\notes/', /would become "\/notes\/"/],
] as [unknown, RegExp][]) {
  test(`rejects the path ${JSON.stringify(pathUrl)}`, () => {
    const problems = mount.check({ pathUrl, state: 'stateless' });
    assert.equal(problems.length, 1);
    assert.match(problems[0], expected);
  });
}

for (const [state, expected] of [
  [undefined, /state" in package\.json is missing; declare "stateless" or "stateful"/],
  ['Stateful', /is not "stateless" or "stateful"/],
  [['stateful'], /is not "stateless" or "stateful"/],
  [null, /is not "stateless" or "stateful"/],
] as [unknown, RegExp][]) {
  test(`rejects the state ${JSON.stringify(state)}`, () => {
    const problems = mount.check({ pathUrl: 'https://app.invalid/', state });
    assert.equal(problems.length, 1);
    assert.match(problems[0], expected);
  });
}

test('requires the declaration after the first install, and keeps it', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project({ cfInfra: undefined });
  await fixtures.configure(dir);
  await assert.rejects(fixtures.configure(dir), /pathUrl" in package\.json is missing[^]*state" in package\.json is missing/);
  const path = join(dir, 'package.json');
  writeFileSync(path, JSON.stringify({ ...fixtures.manifest(dir), cfInfra: fixtures.declaration }));
  await fixtures.configure(dir);
  const written = readFileSync(path, 'utf8');
  assert.deepEqual(fixtures.manifest(dir).cfInfra, { ...fixtures.declaration, contract: fixtures.manifest(join(import.meta.dirname, '..')).version });
  await fixtures.configure(dir);
  assert.equal(readFileSync(path, 'utf8'), written);
});

test('rejects a wrong or incomplete declaration at the first install', async (t) => {
  const fixtures = new Fixtures(t);
  await assert.rejects(fixtures.configure(fixtures.project({ cfInfra: { ...fixtures.declaration, state: 'both' } })), /cfInfra\.state/);
  await assert.rejects(fixtures.configure(fixtures.project({ cfInfra: { state: 'stateful' } })), /cfInfra\.pathUrl" in package\.json is missing/);
});

test('reports a published package without a valid declaration', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  await fixtures.configure(dir);
  assert.deepEqual(check(dir), []);
  const manifest = fixtures.manifest(dir);
  const { pathUrl: _pathUrl, ...cfInfra } = manifest.cfInfra;
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...manifest, cfInfra: { ...cfInfra, state: 'x' } }));
  assert.equal(check(dir).length, 2);
  assert.match(check(dir).join('\n'), /cfInfra\.pathUrl[^]*cfInfra\.state/);
});
