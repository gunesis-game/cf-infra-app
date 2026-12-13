import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { Fixtures } from './fixtures.ts';

const write = (dir: string, name: string, text: string): void => {
  mkdirSync(dirname(join(dir, name)), { recursive: true });
  writeFileSync(join(dir, name), text);
};

for (const [name, code, expected] of [
  ['a.ts', "import { env } from 'cloudflare:workers';", /\.\/src\/a\.ts: imports "cloudflare:workers"/],
  ['a.ts', "import'cloudflare:workers';", /cloudflare:workers/],
  ['a.ts', 'export * from "cloudflare:workers";', /cloudflare:workers/],
  ['deep/a.js', 'await import(`cloudflare:workers`);', /\.\/src\/deep\/a\.js: imports/],
  ['a.ts', 'enum Color { Red }', /cannot strip the types.*enum/],
  ['a.ts', 'class A { constructor(private x: number) {} }', /cannot strip the types/],
  ['a.ts', 'const = 1;', /cannot strip the types/],
  ['a.cjs', "const { env } = require('cloudflare:workers');", /\.\/src\/a\.cjs: imports "cloudflare:workers"/],
  ['a.cts', "const { env } = require( 'cloudflare:workers') as any;", /cloudflare:workers/],
  ['a.ts', "import data from 'cloudflare:data' with { type: 'json' };", /cloudflare:data/],
  ['a.tsx', '', /JSX/],
] as [string, string, RegExp][]) {
  test(`rejects code that the root cannot run: ${name} with ${code}`, async (t) => {
    const fixtures = new Fixtures(t);
    const dir = fixtures.project();
    write(dir, `src/${name}`, code);
    await assert.rejects(fixtures.configure(dir), expected);
  });
}

for (const [name, code] of [
  ['a.ts', "import type { KVNamespace } from 'cloudflare:workers';\nconst text = \"import 'cloudflare:workers'\"; // import 'cloudflare:workers'\nArray.from('cloudflare:x', String);"],
  ['a.ts', "import { join } from 'node:path';\nconst lazy = await import('./b.ts' );"],
  ['a.test.ts', "import 'cloudflare:test';"],
  ['data.json', '{}'],
  ['a.cjs', "module.exports = require('node:path');"],
  ['a.cts', "const path: unknown = require('node:path');\nmodule.exports = path;"],
  ['a.ts', "import data from './data.json' with { type: 'json' };"],
  ['a.ts', "await import('./data.json', { with: { type: 'json' } });"],
]) {
  test(`accepts ${name} with ${code}`, async (t) => {
    const fixtures = new Fixtures(t);
    const dir = fixtures.project();
    write(dir, `src/${name}`, code);
    await fixtures.configure(dir);
  });
}

for (const [parameters, accepted] of [
  ['', true],
  ['name = "x"', true],
  ['name?: string', true],
  ['...names: string[]', true],
  ['cache: Map<string, Map<string, number>> = new Map(), { a }: { a?: string } = {},', true],
  ['make: () => Map<string, number> = () => new Map()', true],
  ['name: string', false],
  ['name = "x", other: string', false],
  ['{ name }: { name: string }', false],
  ['make: () => string', false],
] as [string, boolean][]) {
  test(`${accepted ? 'accepts' : 'rejects'} the constructor parameters (${parameters})`, async (t) => {
    const fixtures = new Fixtures(t);
    const configured = fixtures.configure(fixtures.project({}, fixtures.plugin.replace('{\n', `{\n  constructor(${parameters}) { }\n`)));
    if (accepted) await configured;
    else await assert.rejects(configured, /constructor that needs arguments/);
  });
}

for (const [files, expected] of [
  [undefined, ['src', 'config']],
  [['dist'], ['src', 'config', 'dist']],
  [['./src/', 'assets'], ['config', './src/', 'assets']],
  [['src/**/*', '/config', '!**/*.test.ts'], ['src/**/*', '/config', '!**/*.test.ts']],
  [['src/app.ts', '!docs'], ['src', 'config', 'src/app.ts', '!docs']],
]) {
  test(`publishes src and config when "files" is ${JSON.stringify(files)}`, async (t) => {
    const fixtures = new Fixtures(t);
    const dir = fixtures.project({ files });
    write(dir, 'src/app.test.ts', '');
    await fixtures.configure(dir);
    await fixtures.configure(dir);
    assert.deepEqual(fixtures.manifest(dir).files, expected);
  });
}

for (const item of ['!src', '!/src/logs/', '!logs', '!**/logs', '!src/lo*', '!*.json', '!*.TS', '!config/logger.ts', '!**']) {
  test(`rejects "files" with ${item}`, async (t) => {
    const fixtures = new Fixtures(t);
    const dir = fixtures.project({ files: ['src', 'config', item] });
    write(dir, 'src/logs/log.ts', '');
    await assert.rejects(fixtures.configure(dir), /out of the published package/);
  });
}

for (const name of ['src/.gitignore', 'src/deep/.npmignore', 'config/.gitignore']) {
  test(`rejects ${name}`, async (t) => {
    const fixtures = new Fixtures(t);
    const dir = fixtures.project();
    write(dir, name, '');
    await assert.rejects(fixtures.configure(dir), /can leave files out of the published package/);
  });
}
