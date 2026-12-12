/** Entry point of `pnpm run build`. It only creates the classes and connects them; all logic is in src/. */
import { join } from 'node:path';
import { NpmrcSettings } from './src/npmrc-settings.ts';
import { ReleaseBuilder } from './src/release/release-builder.ts';
import { TextFiles } from './src/text-files.ts';

const packageDir = import.meta.dirname;
const files = new TextFiles();

new ReleaseBuilder(files, new NpmrcSettings(files, packageDir), packageDir, join(packageDir, 'dist')).build();
