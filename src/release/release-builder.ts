import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import type { NpmrcSettings } from '../npmrc-settings.ts';
import type { TextFiles } from '../text-files.ts';
import type { WorkspaceSettings } from '../workspace-settings.ts';
import type { ReleaseAge } from './release-age.ts';

/**
 * Builds the publishable package: JavaScript for pnpm to load, because Node does not strip
 * types inside node_modules, and the interfaces as TypeScript for configured projects.
 */
export class ReleaseBuilder {
  readonly #files: TextFiles;
  readonly #npmrc: NpmrcSettings;
  readonly #workspace: WorkspaceSettings;
  readonly #releaseAge: ReleaseAge;
  readonly #packageDir: string;
  readonly #outputDir: string;

  constructor(
    files: TextFiles,
    npmrc: NpmrcSettings,
    workspace: WorkspaceSettings,
    releaseAge: ReleaseAge,
    packageDir: string,
    outputDir: string,
  ) {
    this.#files = files;
    this.#npmrc = npmrc;
    this.#workspace = workspace;
    this.#releaseAge = releaseAge;
    this.#packageDir = packageDir;
    this.#outputDir = outputDir;
  }

  async build(): Promise<void> {
    const manifest = JSON.parse(this.#files.read(join(this.#packageDir, 'package.json')));
    this.#checkManifest(manifest);
    await this.#releaseAge.check(manifest.packageManager, Number(this.#workspace.values().minimumReleaseAge ?? 0));
    const npmrc = this.#npmrc.text();
    this.#files.removeDir(this.#outputDir);

    const sources = ['src', 'src/testing'].flatMap((dir) => this.#typeScriptFiles(dir).map((name) => `${dir}/${name}`));
    for (const name of ['pnpmfile.ts', ...sources]) {
      this.#write(name.replace(/\.ts$/, '.mjs'), this.#toJavaScript(this.#files.read(join(this.#packageDir, name))));
    }
    const contract = this.#typeScriptFiles('src/contract').map((name) => `src/contract/${name}`);
    for (const name of [...contract, 'pnpm-workspace.yaml', 'README.md', 'LICENSE']) {
      this.#write(name, this.#files.read(join(this.#packageDir, name)));
    }
    this.#write('npmrc', npmrc);
    this.#write('package.json', `${JSON.stringify(this.#publishedManifest(manifest), null, 2)}\n`);
    this.#write('.pnpmfile.mjs', this.#packingHook(manifest.packageManager));
  }

  #checkManifest(manifest: Record<string, any>): void {
    if (!/^(?:@[\w.-]+\/)?pnpm-plugin-[\w.-]+$/.test(manifest.name ?? '')) {
      throw new Error('cf-infra-app: pnpm only loads plugins named pnpm-plugin-* or @scope/pnpm-plugin-*');
    }
    for (const field of ['version', 'packageManager']) {
      if (typeof manifest[field] !== 'string') throw new Error(`cf-infra-app: package.json has no ${field}`);
    }
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      if (manifest[field] !== undefined) throw new Error(`cf-infra-app: a pnpm plugin must not have ${field}`);
    }
  }

  /** The repository itself stays private, so that only the built package can be published. */
  #publishedManifest(manifest: Record<string, any>): Record<string, unknown> {
    const { private: _private, scripts: _scripts, devDependencies: _devDependencies, ...published } = manifest;
    return { ...published, files: ['pnpmfile.mjs', 'pnpm-workspace.yaml', 'npmrc', 'src'] };
  }

  /** pnpm leaves packageManager out when it packs, but configured projects inherit it. */
  #packingHook(packageManager: string): string {
    return `export const hooks = {
  beforePacking: (manifest) => ({ ...manifest, packageManager: ${JSON.stringify(packageManager)} }),
};
`;
  }

  #toJavaScript(source: string): string {
    return stripTypeScriptTypes(source).replace(/^(import .* from '\.{1,2}\/.*)\.ts';$/gm, "$1.mjs';");
  }

  #typeScriptFiles(dir: string): string[] {
    return this.#files.list(join(this.#packageDir, dir)).filter((name) => name.endsWith('.ts'));
  }

  #write(name: string, text: string): void {
    this.#files.write(join(this.#outputDir, name), text);
  }
}
