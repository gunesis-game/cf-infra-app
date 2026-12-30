import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { TextFiles } from '../src/text-files.ts';
import { WorkspaceSettings } from '../src/workspace-settings.ts';
import { Fixtures } from './fixtures.ts';

const workspace = new WorkspaceSettings(new TextFiles(), '', 'pnpm-workspace.yaml', ['registries']);

test('writes the interfaces and accepts a valid plugin repeatedly', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  await fixtures.configure(dir);
  await fixtures.configure(dir);
  assert.deepEqual(readdirSync(join(dir, 'config')), ['bootstrap.ts', 'cf-infra.json', 'child-processes.ts', 'context.ts', 'error-log-queue.ts', 'folder.ts', 'group-channel.ts', 'hub-channel.ts', 'identity.ts', 'info-log-queue.ts', 'log-message-queue.ts', 'logger.ts', 'mount.ts', 'shared-text.ts', 'shared-user-file.ts', 'shared-user-files.ts', 'state-consumer.ts', 'state-producer.ts', 'stop-context.ts', 'user-file.ts', 'user-files-error.ts', 'user-files.ts', 'warn-log-queue.ts']);
});

test('applies the workspace settings to the current run and to the project file', async (t) => {
  const fixtures = new Fixtures(t);
  const rootProjectManifestDir = fixtures.project();
  const path = join(rootProjectManifestDir, 'pnpm-workspace.yaml');
  writeFileSync(path, 'packages:\r\n  - lib\r\nminimumReleaseAge: 1\r\n');
  const config = await fixtures.configure(rootProjectManifestDir, undefined, { a: 1, minimumReleaseAge: 1 });
  assert.deepEqual(config, {
    rootProjectManifestDir,
    a: 1,
    minimumReleaseAge: 10080,
    minimumReleaseAgeExclude: ['@gunesis-game/*'],
    minimumReleaseAgeStrict: true,
    trustPolicy: 'no-downgrade',
    trustLockfile: false,
    blockExoticSubdeps: true,
    strictDepBuilds: true,
    allowBuilds: {},
    registry: 'https://npm.pkg.github.com/gunesis-game/',
    registriesByScope: { default: 'https://npm.pkg.github.com/gunesis-game/', '@gunesis-game': 'https://npm.pkg.github.com/' },
    registriesByPrefix: {},
  });
  const written = readFileSync(path, 'utf8');
  assert.ok(written.startsWith('packages:\r\n  - lib\r\nminimumReleaseAge: 10080\r\n'));
  await fixtures.configure(rootProjectManifestDir);
  assert.equal(readFileSync(path, 'utf8'), written);
});

test('leaves the project no registry but this package\'s own', async (t) => {
  const fixtures = new Fixtures(t);
  const other = 'https://other.test/';
  const dir = fixtures.project({ publishConfig: { registry: other, '@gunesis-game:registry': other, access: 'restricted' } });
  const path = (name: string) => join(dir, name);
  writeFileSync(path('.npmrc'), `@other:registry=${other}\nregistry=${other}\n//other.test/:_authToken=secret\n`);
  writeFileSync(path('pnpm-workspace.yaml'), `registry: ${other}\npackages:\n  - lib\nregistries:\n  default: ${other}\n  '@other': ${other}\n"namedRegistries":\n  gh: ${other}\n`);
  const config = await fixtures.configure(dir, undefined, {
    registry: other,
    registriesByScope: { default: other, '@other': other },
    registriesByPrefix: { gh: other },
  });
  assert.ok(!JSON.stringify(config).includes(other));
  for (const name of ['.npmrc', 'pnpm-workspace.yaml', 'package.json']) assert.ok(!readFileSync(path(name), 'utf8').includes(other), name);
  assert.match(readFileSync(path('.npmrc'), 'utf8'), /^\/\/other\.test\/:_authToken=secret$/m);
  assert.match(readFileSync(path('pnpm-workspace.yaml'), 'utf8'), /^packages:\n  - lib\nminimumReleaseAge: /);
  assert.deepEqual(fixtures.manifest(dir).publishConfig, { access: 'public' });

  const onlyRegistry = fixtures.project({ publishConfig: { registry: other } });
  await fixtures.configure(onlyRegistry);
  assert.deepEqual(fixtures.manifest(onlyRegistry).publishConfig, { access: 'public' });
});

test('refuses a command that overrides its settings once the project is configured', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  const { rootProjectManifestDir: _dir, ...required } = await fixtures.configure(dir) as Record<string, any>;
  const jsr = { '@jsr': 'https://npm.jsr.io/' };
  const scopes = required.registriesByScope;
  await fixtures.configure(dir, undefined, { ...required, registriesByScope: { ...scopes, ...jsr }, registriesByPrefix: undefined });

  const other = 'https://other.test/';
  for (const override of [
    { registry: other },
    { registriesByScope: { ...scopes, default: other } },
    { registriesByScope: { ...scopes, '@gunesis-game': other } },
    { registriesByScope: { ...scopes, '@other': other } },
    { registriesByScope: { ...scopes, '@jsr': other } },
    { registriesByPrefix: { gh: other } },
    { minimumReleaseAge: 0 },
    { minimumReleaseAgeExclude: ['@gunesis-game/*', 'other'] },
    { trustPolicy: 'off' },
    { allowBuilds: { other: true } },
  ]) {
    const [name] = Object.keys(override);
    await assert.rejects(fixtures.configure(dir, undefined, { ...required, ...override }), new RegExp(`would not use the required ${name}\\.`));
  }
});

test('creates the workspace file when the project has none', async (t) => {
  const fixtures = new Fixtures(t);
  const rootProjectManifestDir = fixtures.project();
  await fixtures.configure(rootProjectManifestDir);
  const written = readFileSync(join(rootProjectManifestDir, 'pnpm-workspace.yaml'), 'utf8');
  assert.deepEqual(workspace.parse(written), workspace.parse(fixtures.authority()));
});

test('authority settings replace the whole value; everything else is kept', () => {
  const mine = `# mine
packages:
- a
# inside
- b

# builds
"allowBuilds":
  # trusted
  evil: true
catalog: {
  x: 1.0.0
}
`;
  const merged = workspace.merge(mine, 'allowBuilds: {}\ntrustLockfile: false\n');
  assert.equal(merged, `# mine
packages:
- a
# inside
- b

# builds
allowBuilds: {}
catalog: {
  x: 1.0.0
}
trustLockfile: false
`);
  assert.equal(workspace.merge(merged, 'allowBuilds: {}\ntrustLockfile: false\n'), merged);
});

for (const yaml of ['{minimumReleaseAge: 1}', '? minimumReleaseAge\n: 1', '"minimum\\u0052eleaseAge": 1', 'a: 1\na: 2', 'a: 1\n---\nb: 1']) {
  test(`rejects workspace YAML it cannot merge safely: ${JSON.stringify(yaml)}`, (t) => {
    const fixtures = new Fixtures(t);
    assert.throws(() => workspace.merge(yaml, fixtures.authority()), /cf-infra-app/);
  });
}

test('rejects runnable packages', async (t) => {
  const fixtures = new Fixtures(t);
  await assert.rejects(fixtures.configure(fixtures.project({ bin: './src/app.ts' })), /"bin"/);
  await assert.rejects(fixtures.configure(fixtures.project({ scripts: { start: 'node .' } })), /"start"/);
});

test('requires a Bootstrap once the interfaces exist', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project({}, '');
  await fixtures.configure(dir);
  await assert.rejects(fixtures.configure(dir), /no class in src\/ implements Bootstrap/);
});

test('rejects missing and changed interfaces', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  await fixtures.configure(dir);
  const path = join(dir, 'config/logger.ts');
  const original = readFileSync(path, 'utf8');
  rmSync(path);
  await assert.rejects(fixtures.configure(dir), /logger\.ts is missing/);
  writeFileSync(path, `${original}// edit`);
  await assert.rejects(fixtures.configure(dir), /logger\.ts was changed/);
  writeFileSync(path, original.replaceAll('\n', '\r\n'));
  await fixtures.configure(dir);
});

test('does not overwrite a file the project already had', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  await fixtures.configure(dir);
  writeFileSync(join(dir, 'config/bootstrap.ts'), 'mine');
  await assert.rejects(fixtures.configure(dir), /bootstrap\.ts was changed/);
  assert.equal(readFileSync(join(dir, 'config/bootstrap.ts'), 'utf8'), 'mine');
});

test('reconfiguring cleans up what was dropped and ends up like a new project', async (t) => {
  const fixtures = new Fixtures(t);
  const yaml = 'packages:\n  - lib\n';
  const [old, fresh] = [fixtures.project(), fixtures.project()];
  for (const dir of [old, fresh]) writeFileSync(join(dir, 'pnpm-workspace.yaml'), yaml);
  await fixtures.configure(old);
  writeFileSync(join(old, 'config/own.ts'), 'mine');
  const source = fixtures.nextVersion();
  await fixtures.configure(old, source);
  await fixtures.configure(fresh, source);

  assert.equal(existsSync(join(old, 'config/identity.ts')), false);
  assert.equal(readFileSync(join(old, 'config/own.ts'), 'utf8'), 'mine');
  for (const name of ['pnpm-workspace.yaml', ...readdirSync(join(fresh, 'config')).map((name) => `config/${name}`)]) {
    assert.equal(readFileSync(join(old, name), 'utf8'), readFileSync(join(fresh, name), 'utf8'), name);
  }
  const settings = workspace.parse(readFileSync(join(old, 'pnpm-workspace.yaml'), 'utf8'));
  assert.equal(settings.minimumReleaseAge, 20160);
  assert.equal('trustPolicy' in settings, false);
  assert.deepEqual(settings.packages, ['lib']);
});

test('reconfiguring touches nothing when an interface was edited', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  await fixtures.configure(dir);
  writeFileSync(join(dir, 'config/identity.ts'), 'edited');
  const snapshot = (): string[] => ['pnpm-workspace.yaml', 'config/logger.ts', 'config/identity.ts', 'config/cf-infra.json'].map((name) => readFileSync(join(dir, name), 'utf8'));
  const before = snapshot();
  await assert.rejects(fixtures.configure(dir, fixtures.nextVersion()), /identity\.ts was changed/);
  assert.deepEqual(snapshot(), before);
});

test('reconfiguring reports a plugin that no longer fits the new interfaces', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  await fixtures.configure(dir);
  const source = fixtures.nextVersion();
  const app = join(source, 'src/contract/bootstrap.ts');
  writeFileSync(app, readFileSync(app, 'utf8').replace('  handle(', '  schedule(): void;\n  handle('));
  await assert.rejects(fixtures.configure(dir, source), /does not implement Bootstrap\.schedule/);
});

test('a setting the project adds itself after it was dropped is kept', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  const source = fixtures.nextVersion();
  await fixtures.configure(dir);
  await fixtures.configure(dir, source);
  const path = join(dir, 'pnpm-workspace.yaml');
  writeFileSync(path, `${readFileSync(path, 'utf8')}trustPolicy: off\n`);
  await fixtures.configure(dir, source);
  assert.match(readFileSync(path, 'utf8'), /trustPolicy: off/);
});

test('restores the interfaces after all of them are deleted', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  await fixtures.configure(dir);
  for (const name of readdirSync(join(dir, 'config')).filter((name) => name.endsWith('.ts'))) rmSync(join(dir, 'config', name));
  await fixtures.configure(dir);
  assert.ok(existsSync(join(dir, 'config/bootstrap.ts')));
});

for (const record of ['{', 'null', '{"files":{"../src/app.ts":"x"},"settings":[],"npmrc":[],"fields":[]}', '{"files":{},"settings":[1],"npmrc":[],"fields":[]}', '{"files":{},"settings":[]}']) {
  test(`rejects a damaged record: ${record}`, async (t) => {
    const fixtures = new Fixtures(t);
    const dir = fixtures.project();
    await fixtures.configure(dir);
    writeFileSync(join(dir, 'config/cf-infra.json'), record);
    await assert.rejects(fixtures.configure(dir), /is damaged/);
    assert.ok(existsSync(join(dir, 'src/app.ts')));
  });
}

for (const extra of [
  'export const x = 1;',
  'export function f() {}',
  'export default {};',
  'export * from "./other.ts";',
  'export { App as Other };',
  'export type T = string;',
  'export class Plain {}',
  'export class Fake implements Other {}',
  'export class Second implements Bootstrap { handle() {} }',
  'const r = /[/\'"`]/; export const hidden = 1;',
  'const t = `${`}`}`; export const hidden = 1;',
]) {
  test(`rejects the extra export: ${extra}`, async (t) => {
    const fixtures = new Fixtures(t);
    await assert.rejects(fixtures.configure(fixtures.project({}, `${fixtures.plugin}${extra}\n`)), /is not allowed/);
  });
}

test('ignores the word export in comments, strings, templates and regexes', async (t) => {
  const fixtures = new Fixtures(t);
  const noise = '// export const a\n/* export const b */\nconst c = "export const c", d = `export ${"}"} e`, e = /export [/`]/, f = 4 / 2 / 1;\n';
  await fixtures.configure(fixtures.project({}, noise + fixtures.plugin));
});

test('rejects an interface that does not come from the contract', async (t) => {
  const fixtures = new Fixtures(t);
  const entry = fixtures.plugin.replace('../config/bootstrap.ts', './mine.ts');
  const dir = fixtures.project({}, entry);
  await fixtures.configure(dir);
  await assert.rejects(fixtures.configure(dir), /no class in src\/ implements Bootstrap/);
});

test('rejects a class without the interface members', async (t) => {
  const fixtures = new Fixtures(t);
  const entry = `${fixtures.bootstrapImport}export class App implements Bootstrap { other() { this.handle(); } }`;
  await assert.rejects(fixtures.configure(fixtures.project({}, entry)), /does not implement Bootstrap\.handle/);
});

test('requires the members an interface inherits', async (t) => {
  const fixtures = new Fixtures(t);
  const source = fixtures.nextVersion();
  const path = join(source, 'src/contract/bootstrap.ts');
  writeFileSync(path, readFileSync(path, 'utf8').replace('interface Bootstrap', 'interface Bootstrap extends Clock'));
  await assert.rejects(fixtures.configure(fixtures.project(), source), /does not implement Bootstrap\.now/);
});

test('overrides the package.json fields it owns and keeps the rest', async (t) => {
  const fixtures = new Fixtures(t);
  const own = fixtures.manifest(join(import.meta.dirname, '..'));
  const dir = fixtures.project({
    type: 'commonjs',
    engines: { node: '20' },
    packageManager: 'pnpm@11.0.0',
    scripts: { test: 'x' },
    exports: { './secret': './secret.ts' },
    dependencies: { a: '1.0.0' },
  });
  await fixtures.configure(dir);
  assert.deepEqual(fixtures.manifest(dir), {
    name: 'demo',
    version: '1.0.0',
    type: 'module',
    engines: own.engines,
    packageManager: own.packageManager,
    scripts: { test: 'x' },
    exports: { './bootstrap': './src/app.ts' },
    dependencies: { a: '1.0.0' },
    cfInfra: { ...fixtures.declaration, contract: own.version },
    publishConfig: { access: 'public' },
    files: ['src', 'config'],
  });
  const path = join(dir, 'package.json');
  const tabs = `${JSON.stringify(fixtures.manifest(dir), null, '\t')}\n\n`;
  writeFileSync(path, tabs);
  await fixtures.configure(dir);
  assert.equal(readFileSync(path, 'utf8'), tabs);
});

test('only exports the Bootstrap, and lets a project use the other interfaces itself', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  const me = join(dir, 'src/people/me.ts');
  mkdirSync(join(dir, 'src/people'));
  writeFileSync(me, `import type { Identity } from '../../config/identity.ts';
export default class Me implements Identity { readonly user = 'a'; readonly email = 'b'; }`);
  writeFileSync(join(dir, 'src/helper.ts'), 'export class Helper {}\nexport const x = 1;\n');
  await fixtures.configure(dir);
  assert.deepEqual(fixtures.manifest(dir).exports, { './bootstrap': './src/app.ts' });
});

test('rejects two classes that implement the same interface', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  writeFileSync(join(dir, 'src/other.ts'), fixtures.plugin);
  await assert.rejects(fixtures.configure(dir), /both \.\/src\/app\.ts and \.\/src\/other\.ts implement Bootstrap/);
});

test('rejects packages the root cannot install or that override their exports', async (t) => {
  const fixtures = new Fixtures(t);
  await assert.rejects(fixtures.configure(fixtures.project({ private: true })), /"private"/);
  await assert.rejects(fixtures.configure(fixtures.project({ version: undefined })), /no "version"/);
  await assert.rejects(fixtures.configure(fixtures.project({ publishConfig: { exports: {} } })), /"publishConfig\.exports"/);
  await assert.rejects(fixtures.configure(fixtures.project({ publishConfig: { type: 'commonjs' } })), /"publishConfig\.type"/);
  await assert.rejects(fixtures.configure(fixtures.project({ publishConfig: { directory: 'dist' } })), /"publishConfig\.directory"/);
});

test('reconfiguring removes package.json fields that were dropped', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project();
  await fixtures.configure(dir);
  const source = fixtures.nextVersion();
  const wiring = join(source, 'pnpmfile.ts');
  writeFileSync(wiring, readFileSync(wiring, 'utf8').replace("['type', 'engines', 'packageManager']", "['type']"));
  await fixtures.configure(dir, source);
  assert.deepEqual(Object.keys(fixtures.manifest(dir)), ['name', 'version', 'cfInfra', 'type', 'publishConfig', 'exports', 'files']);
});

test('refuses to run when its own package.json lost an inherited field', async (t) => {
  const fixtures = new Fixtures(t);
  const source = fixtures.nextVersion();
  const { packageManager, ...packed } = fixtures.manifest(source);
  writeFileSync(join(source, 'package.json'), JSON.stringify(packed));
  await assert.rejects(fixtures.configure(fixtures.project(), source), /its own package\.json has no packageManager/);
});

test('projects inherit the publish access of this package, also when it changes', async (t) => {
  const fixtures = new Fixtures(t);
  const dir = fixtures.project({ publishConfig: { access: 'restricted', tag: 'next' } });
  await fixtures.configure(dir);
  assert.deepEqual(fixtures.manifest(dir).publishConfig, { access: 'public', tag: 'next' });

  const source = fixtures.nextVersion();
  const own = fixtures.manifest(source);
  writeFileSync(join(source, 'package.json'), JSON.stringify({ ...own, publishConfig: { ...own.publishConfig, access: 'restricted' } }));
  await fixtures.configure(dir, source);
  assert.deepEqual(fixtures.manifest(dir).publishConfig, { access: 'restricted', tag: 'next' });

  writeFileSync(join(source, 'package.json'), JSON.stringify({ ...own, publishConfig: {} }));
  await assert.rejects(fixtures.configure(dir, source), /publishConfig\.access in its own package\.json/);
});
