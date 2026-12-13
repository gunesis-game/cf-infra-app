/** Entry point of `pnpm run build`. It only creates the classes and connects them; all logic is in src/. */
import { join } from 'node:path';
import { NpmrcSettings } from './src/npmrc-settings.ts';
import { ReleaseAge } from './src/release/release-age.ts';
import { ReleaseBuilder } from './src/release/release-builder.ts';
import { TextFiles } from './src/text-files.ts';
import { WorkspaceSettings } from './src/workspace-settings.ts';

const packageDir = import.meta.dirname;
const files = new TextFiles();

await new ReleaseBuilder(
  files,
  new NpmrcSettings(files, packageDir),
  new WorkspaceSettings(files, packageDir, 'pnpm-workspace.yaml', []),
  new ReleaseAge('https://registry.npmjs.org', fetch),
  packageDir,
  join(packageDir, 'dist'),
).build();
