# cf-infra-app

A [pnpm](https://pnpm.io/) [plugin](https://pnpm.io/pnpmfile#hooksupdateconfigconfig-config--promiseconfig) that prepares Node.js projects to run on Cloudflare infrastructure.

Configured projects contain no Cloudflare code and do not run by themselves. They are plugins: they implement the interfaces this package gives them, and are installed, directly or through other projects, into a root project. The root has the Cloudflare code and calls them.

## Configure a project

1. Copy this repository's `.npmrc` into the project, and give pnpm a GitHub token that can read packages. Keep the token in your user configuration, not in the project.
2. Add this to the project's `pnpm-workspace.yaml`:

   ```yaml
   minimumReleaseAgeExclude:
     - '@gunesis-game/*'
   ```

3. Install the plugin, which writes the interfaces to `config/`:

   ```sh
   pnpm add --config @gunesis-game/pnpm-plugin-cf-infra
   ```

4. Implement `Bootstrap` in `src/`. Until you do, every later pnpm command fails.

   ```ts
   import type { Bootstrap } from '../config/bootstrap.ts';
   import type { Identity } from '../config/identity.ts';
   import type { KeyValueStore } from '../config/key-value-store.ts';
   import type { Logger } from '../config/logger.ts';

   export class App implements Bootstrap {
     async handle(identity: Identity, kv: KeyValueStore, logger: Logger, request: Request): Promise<Response> {
       return new Response(await kv.get(new URL(request.url).pathname));
     }
   }
   ```

Commit everything the plugin writes, including `config/cf-infra.json`. A later version uses that file to clean up what it no longer needs.

## What it manages

This package is the authority for everything below, and applies it on every pnpm command. The rest of the project's files and settings are left alone.

| In the project | Managed |
|---|---|
| `config/*.ts` | The interfaces. They must not be edited. |
| `package.json` | `type`, `engines` and `packageManager` are inherited from this package. `exports` is generated from the classes in `src/` that implement an interface, for example `./bootstrap`. |
| `pnpm-workspace.yaml` | Every setting in this repository's file |
| `.npmrc` | Every setting in this repository's file. It must never contain a token. |

pnpm fails with an explanation if the project:

- has a `bin` entry or a `start` script
- has no class that implements `Bootstrap`, or two that implement the same interface
- exports anything else from a file that implements an interface
- has edited or missing interface files
- is `private`, or has no name or version

## Develop

```sh
pnpm run test
pnpm run build
```

`build` writes the publishable package to `dist/`. To publish it to GitHub Packages, raise `version` in `package.json`, commit, and run `pnpm run release` on `main`.
