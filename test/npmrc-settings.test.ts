import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { NpmrcSettings } from '../src/npmrc-settings.ts';
import { TextFiles } from '../src/text-files.ts';
import { Fixtures } from './fixtures.ts';

const own = readFileSync(join(import.meta.dirname, '../.npmrc'), 'utf8').trim().split(/\r?\n/);
const scope = '@gunesis-game:registry=';

test('replaces its settings, keeps tokens and comments, and cleans up on reconfigure', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  const path = join(dir, '.npmrc');
  writeFileSync(path, '; mine\r\nregistry = https://example.test/\r\n//example.test/:_authToken=secret\r\n"registry"=https://again.test/\r\n@gunesis-game:registry=https://redirect.test/\r\n');
  await fixtures.configure(dir);
  const expected = `; mine\r\n${own[0]}\r\n//example.test/:_authToken=secret\r\n${own[1]}\r\n`;
  assert.equal(readFileSync(path, 'utf8'), expected);
  await fixtures.configure(dir);
  assert.equal(readFileSync(path, 'utf8'), expected);

  assert.ok(own[0].startsWith('registry=') && own[1].startsWith(scope));

  const source = fixtures.nextVersion();
  writeFileSync(join(source, '.npmrc'), '@gunesis-game:registry=https://npm.pkg.github.com\n');
  await fixtures.configure(dir, source);
  assert.equal(readFileSync(path, 'utf8'), '; mine\r\n//example.test/:_authToken=secret\r\n@gunesis-game:registry=https://npm.pkg.github.com\r\n');
});

test('creates .npmrc when the project has none', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  await fixtures.configure(dir);
  assert.equal(readFileSync(join(dir, '.npmrc'), 'utf8'), `${own.join('\n')}\n`);
});

test('refuses to distribute credentials, but allows environment variables', (t) => {
  const dir = new Fixtures(t).temporaryDir();
  const settings = new NpmrcSettings(new TextFiles(), dir);
  for (const line of ['//npm.pkg.github.com/:_authToken=secret', '_auth=secret', '//x/:_password = secret', '//x/:_authToken=${A}secret']) {
    writeFileSync(join(dir, '.npmrc'), `${line}\n`);
    assert.throws(() => settings.text(), /must not contain the credential/);
    assert.throws(() => settings.text(), (error: Error) => !error.message.includes('secret'));
  }
  writeFileSync(join(dir, '.npmrc'), '//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}\n');
  assert.deepEqual(settings.keys(), ['//npm.pkg.github.com/:_authToken']);
});

test('rejects sections, which would hide the settings after them', () => {
  const settings = new NpmrcSettings(new TextFiles(), '');
  assert.throws(() => settings.merge('[section]\n', 'registry=x\n'), /cannot read this line/);
});
