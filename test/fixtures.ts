import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';

/** Temporary projects and package versions, removed when the test ends. */
export class Fixtures {
  readonly #test: TestContext;
  readonly #packageDir = join(import.meta.dirname, '..');
  readonly bootstrapImport = `import type { Bootstrap } from '../config/bootstrap.ts';\n`;
  readonly declaration = { pathUrl: 'https://app.invalid/demo/', state: 'stateless' };
  readonly plugin = `${this.bootstrapImport}export class App implements Bootstrap {
  async handle({ request, kv }) { return new Response('export const x = {'); }
}
`;

  constructor(test: TestContext) {
    this.#test = test;
  }

  project(manifest: object = {}, entry: string = this.plugin): string {
    const dir = this.temporaryDir();
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', cfInfra: this.declaration, ...manifest }));
    mkdirSync(join(dir, 'src'));
    if (entry) writeFileSync(join(dir, 'src/app.ts'), entry);
    return dir;
  }

  /** A later version of this package: drops identity.ts and trustPolicy, adds clock.ts, changes logger.ts. */
  nextVersion(): string {
    const dir = this.temporaryDir();
    for (const name of ['package.json', '.npmrc', 'pnpmfile.ts', 'src']) cpSync(join(this.#packageDir, name), join(dir, name), { recursive: true });
    rmSync(join(dir, 'src/contract/identity.ts'));
    writeFileSync(join(dir, 'src/contract/clock.ts'), 'export interface Clock {\n  now(): number;\n}\n');
    writeFileSync(join(dir, 'src/contract/logger.ts'), 'export interface Logger {\n  log(): void;\n}\n');
    writeFileSync(join(dir, 'pnpm-workspace.yaml'), this.authority().replace(/^trustPolicy.*\n/m, '').replace('10080', '20160'));
    return dir;
  }

  manifest(dir: string): Record<string, any> {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  }

  authority(): string {
    return readFileSync(join(this.#packageDir, 'pnpm-workspace.yaml'), 'utf8').replaceAll('\r\n', '\n');
  }

  /** Runs the real pnpm hook of a version of this package, the current one by default. */
  async configure(dir: string, packageDir: string = this.#packageDir, config: object = {}): Promise<Record<string, unknown>> {
    const entry = ['pnpmfile.ts', 'pnpmfile.mjs'].map((name) => join(packageDir, name)).find((path) => existsSync(path));
    const { hooks } = await import(pathToFileURL(entry ?? packageDir).href);
    return hooks.updateConfig({ rootProjectManifestDir: dir, ...config });
  }

  temporaryDir(): string {
    const dir = mkdtempSync(join(tmpdir(), 'cf-infra-'));
    this.#test.after(() => rmSync(dir, { recursive: true }));
    return dir;
  }
}
