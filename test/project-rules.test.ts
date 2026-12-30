import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { SourceMasker } from '../src/source-masker.ts';
import { TextFiles } from '../src/text-files.ts';

/** Enforces AGENTS.md. */
const root = join(import.meta.dirname, '..');
const files = new TextFiles();
const masker = new SourceMasker();
const manifest = JSON.parse(files.read(join(root, 'package.json')));
const workflowDir = join(root, '.github/workflows');
const workflows = readdirSync(workflowDir).map((name) => [name, files.read(join(workflowDir, name))]);
const forbiddenTool = /(?<![\w.@/-])(?:npm|npx|yarn|bun|bunx|tsc|tsx|ts-node|babel)(?![\w.-])/;

for (const name of files.listAll(join(root, 'src')).filter((file) => file.endsWith('.ts'))) {
  test(`src/${name} follows the coding rules`, () => {
    const code = masker.maskLiterals(files.read(join(root, 'src', name)));
    const top = masker.maskNested(code);
    const exported = [...top.matchAll(/^export\b.*/gm)].map(([line]) => line);
    assert.equal(exported.length, 1, 'exports exactly one thing');
    const className = /^export (?:class|interface) (\w+)/.exec(exported[0])?.[1] ?? '';
    assert.equal(`${className.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}.ts`, basename(name), 'is named after its class');
    assert.doesNotMatch(top, /^(?:async\s+)?(?:function|const|let|var|class|type|enum|namespace)\b/m, 'has nothing else at the top level');
    assert.doesNotMatch(code, /(?<![.\w$#])(?:static|private|protected|function|enum|namespace)\s+[\w{*#]/, 'uses no forbidden keyword');
    assert.doesNotMatch(code, /\bimport\s+\w+\s*=/, 'uses no import alias');
  });
}

for (const name of files.listAll(join(root, 'src')).filter((file) => file.endsWith('.ts'))) {
  const source = files.read(join(root, 'src', name));
  if (name.startsWith('testing/')) {
    test(`src/${name} says that it is for testing`, () => {
      assert.match(basename(name), /^test-/, 'its file does');
      assert.match(source, /^\/\*\*\r?\n \* For testing only\.\r?\n(?: \*.*\n)+export (?:class|interface) Test[A-Z]/m, 'its comment and its class do');
      assert.doesNotMatch(source, /cf-infra-app(?! test root)[\]:]/, 'its messages do');
    });
  } else {
    test(`src/${name} does not use what is for testing`, () => assert.doesNotMatch(source, /from '[^']*\/testing\//));
  }
}

for (const name of ['pnpmfile.ts', 'release.ts']) {
  test(`${name} only connects classes`, () => {
    assert.doesNotMatch(masker.maskLiterals(files.read(join(root, name))), /\b(?:function|class|if|for|while)\b/);
  });
}

test('only pnpm 12 and Node 26 are used', () => {
  assert.match(manifest.packageManager, /^pnpm@12\.\d+\.\d+$/);
  assert.deepEqual(manifest.engines, { node: '>=26 <27', pnpm: '>=12 <13' });
  for (const name of ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'bun.lock']) {
    assert.equal(existsSync(join(root, name)), false, name);
  }
  for (const [name, command] of Object.entries(manifest.scripts)) assert.doesNotMatch(String(command), forbiddenTool, name);
});

test('no compiler is a dependency', () => {
  const names = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
  assert.deepEqual(names.filter((name) => /^(?:typescript|tsx|ts-node|esbuild|@babel\/.*|@swc\/.*)$/.test(name)), []);
});

for (const [name, text] of workflows) {
  test(`${name} follows the workflow rules`, () => {
    assert.doesNotMatch(text, forbiddenTool);
    const jobs = text.match(/runs-on:/g)?.length ?? 0;
    assert.equal(text.match(/node-version: 26$/gm)?.length, jobs, 'every job uses Node 26');
    assert.equal(text.match(/node-version:/g)?.length, jobs, 'no job uses another Node version');
    for (const [, action] of text.matchAll(/uses: (\S+)/g)) assert.match(action, /@[0-9a-f]{40}$/, 'actions are pinned to a commit');
  });
}

test('publishing only starts by hand, from main', () => {
  const text = files.read(join(workflowDir, 'publish.yml'));
  assert.match(text, /^on:\n  workflow_dispatch:\n\n/m);
  assert.match(text, /^    if: github\.ref == 'refs\/heads\/main'$/m);
  for (const [name, other] of workflows) {
    if (name !== 'publish.yml') assert.doesNotMatch(other, /packages: write|pnpm (?:run release|publish)/, name);
  }
});
