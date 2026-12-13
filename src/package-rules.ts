/** Checks that a project's package.json describes a plugin for the root, not a package that runs by itself. */
export class PackageRules {
  check(manifest: Record<string, any>): string[] {
    const problems: string[] = [];
    if (manifest.bin !== undefined) problems.push('package.json has "bin"; a plugin must not be runnable');
    if (manifest.scripts?.start !== undefined) problems.push('package.json has a "start" script; a plugin must not be runnable');
    // pnpm replaces the real fields with these when it publishes.
    for (const field of ['bin', 'exports', 'type']) {
      if (manifest.publishConfig?.[field] !== undefined) problems.push(`package.json has "publishConfig.${field}", which would override the plugin's own "${field}"`);
    }
    if (manifest.publishConfig?.directory !== undefined) problems.push('package.json has "publishConfig.directory", which would publish another folder instead of the plugin');
    // Through another project, the root can only install it from a registry (blockExoticSubdeps).
    if (manifest.private === true) problems.push('package.json has "private"; the root installs the plugin from a registry');
    for (const field of ['name', 'version']) {
      if (typeof manifest[field] !== 'string') problems.push(`package.json has no "${field}"; the root installs the plugin from a registry`);
    }
    return problems;
  }
}
