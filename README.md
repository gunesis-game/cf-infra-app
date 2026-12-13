# cf-infra-app

A [pnpm](https://pnpm.io/) [plugin](https://pnpm.io/pnpmfile#hooksupdateconfigconfig-config--promiseconfig) that prepares Node.js projects to run on Cloudflare infrastructure.

Configured projects contain no Cloudflare code and do not run by themselves. They are plugins: they use the interfaces this package gives them, and are installed, directly or through other projects, into a root project. The root has the Cloudflare code and calls them.

## Configure a project

Once per machine, tell pnpm where this package is. Also give it a GitHub token that can read packages, in your user configuration and never in a project.

```sh
pnpm config set --location=global "@gunesis-game:registry" https://npm.pkg.github.com/
```

Then, in each project:

1. Install the plugin. pnpm refuses versions published less than a day ago until the project is configured.

   ```sh
   pnpm add --config "@gunesis-game/pnpm-plugin-cf-infra"
   ```

2. Let it configure the project. This writes the interfaces to `config/`, and updates `.npmrc`, `pnpm-workspace.yaml` and `package.json`:

   ```sh
   pnpm install
   ```

3. Declare in `package.json` where the app is mounted. Until you have done this and the next step, every later pnpm command fails.

   ```json
   "cfInfra": {
     "pathUrl": "https://app.invalid/lobby/"
   }
   ```

   Only the path is used, and it must end in `/`. An app that wants no path of its own uses `/`. The host is a placeholder: the root chooses the real one, whatever you write here.

   Keep the `contract` that the plugin wrote there. To change the path, publish a new version.

4. Implement `Bootstrap` in `src/`.

   ```ts
   // src/app.ts
   import type { Bootstrap } from '../config/bootstrap.ts';
   import type { Context } from '../config/context.ts';
   import type { Players } from './players.ts';

   export class App implements Bootstrap {
     readonly #players: Players;

     constructor(players: Players) {
       this.#players = players;
     }

     async handle({ identity }: Context): Promise<Response> {
       this.#players.seen(identity.user);
       return Response.json({ online: this.#players.count });
     }
   }
   ```

5. If the app keeps data, implement `Stateful` in a class for it. An app can have any number of them.

   ```ts
   // src/players.ts
   import type { Stateful } from '../config/stateful.ts';

   export class Players implements Stateful {
     #lastSeen = new Map<string, number>();

     seen(user: string): void { this.#lastSeen.set(user, Date.now()); }
     get count(): number { return this.#lastSeen.size; }

     save(): unknown { return this.#lastSeen; }
     restore(saved: unknown): void { this.#lastSeen = saved as Map<string, number>; }
   }
   ```

The root creates these classes and passes them to the constructor of the `Bootstrap` class; there is nothing to configure. That constructor:

- takes every class that implements `Stateful`, exactly once, and `Mount` from `config/mount.ts` if it wants that, in any order and nothing else
- names the class itself as the type, `players: Players`, imported from the file that declares it

The constructor of a `Stateful` class can only take `Mount`. What belongs to one request goes to `handle`, in one object that is described in `config/context.ts`.

One instance handles many requests, also at the same time, so do not keep anything in its fields that belongs to one request. The root can create several instances of an app without `Stateful` classes, or drop one at any moment. An app with them has one instance at a time.

### What `Stateful` keeps

The app decides what its data looks like. The root decides where and when it is saved, and restores it in a new instance, for example for a new version of the app.

- **The last changes can be lost.** After a failure, the restored data can be older than the last request, or missing. The app is not told when something is saved, so do not tell a user that it is.
- `save` returns plain data, as `structuredClone` can copy it, and all of it has to fit in memory.
- The root can save whenever a request waits for something. Make changes that belong together without an `await` in between.
- A new version must be able to read what an older version saved. The name of the class identifies its data, so a renamed class starts empty.

### Addresses

`mount.pathUrl` is the app's real address, with the declared path and the root's host. Use it to build links: `new URL('list', mount.pathUrl)`. `request.url` is the real URL too, including the path, and the app only gets requests below its path. Do not store or hard-code the host, because the root may choose another one in a later deployment.

The root decides which module formats it accepts, in the project and in its dependencies, and may refuse an app when it builds it. The plugin does not check this.

Commit everything the plugin writes, including `config/cf-infra.json`. A later version uses that file to clean up what it no longer needs.

## What it manages

This package is the authority for everything below, and applies it on every pnpm command. The rest of the project's files and settings are left alone.

The registries and workspace settings are fixed. If a command-line option, environment variable or user setting would change one, such as `--registry`, the command fails. A plugin cannot act when pnpm does not run it, so this does not cover `--ignore-pnpmfile`, commands that only look up or run other packages, such as `pnpm view` and `pnpm dlx`, or installing this plugin itself with `pnpm add --config`.

| In the project | Managed |
|---|---|
| `config/*.ts` | The interfaces. They must not be edited. |
| `package.json` | `type`, `engines` and `packageManager` are inherited from this package. `exports` is generated from the class in `src/` that implements `Bootstrap`; the root finds the `Stateful` classes itself. `cfInfra.contract` is the version of this package; the rest of `cfInfra` is the author's. `src` and `config` are always in `files`; add anything else the package needs. `publishConfig.access` is inherited too, and registries in `publishConfig` are removed. |
| `pnpm-workspace.yaml` | Every setting in this repository's file. `registry`, `registries` and `namedRegistries` are removed. |
| `.npmrc` | Every setting in this repository's file. All other registries are removed. It must never contain a token. |

pnpm fails with an explanation if the project:

- has a `bin` entry or a `start` script
- has no class that implements `Bootstrap`, or two
- has a constructor that breaks the rules above, or a class that implements `Bootstrap` or `Stateful` and extends another class without a constructor of its own
- exports anything else from a file with a class that implements `Bootstrap` or `Stateful`
- has a `Stateful` class that is not exported, also implements `Bootstrap`, or has the name of another such class or of an interface in `config/`
- has `cloudflare:` imports in `src/`, JSX, or TypeScript that Node.js cannot strip, such as `enum`
- does not declare a valid `pathUrl` in `cfInfra`, or still has the `state` of older versions there. The path may have no user name, password, query or fragment, and must be written as it appears in an address, such as `/a%20b/`
- leaves a file in `src/` or `config/` out of the published package, with `files` or with a `.gitignore` or `.npmignore` in those folders. Tests (`*.test.ts`) may be left out
- has edited or missing interface files
- is `private`, or has no name or version
- has `bin`, `exports`, `type` or `directory` in `publishConfig`

## Visibility

Projects are published with the same access as this package, which is `public`. If a version of this package changes `publishConfig.access` in its `package.json`, projects change with it once they install that version. Do not pass `--access` to `pnpm publish`: pnpm lets it win, and does not tell the plugin.

GitHub Packages has the final say. This package became public without anyone changing its settings: a workflow in its public repository published it. So publish projects the same way, from a workflow in a public repository, with that workflow's `GITHUB_TOKEN`.

GitHub's documentation says instead that new packages start out private, so look at the package's page once, after its first version. If it is private, change that in the [package's settings](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility). Later versions keep the package's visibility, and a public package cannot be made private again. Private packages use the owner's storage and download quota; public ones are free.

## For the root

An app implements `Bootstrap` and `Stateful`. The root implements all other interfaces. An app may have its own classes that implement those, for example to wrap the logger, but the root never sees them.

The root creates the app's classes. The types in their constructors are gone when the code runs, so `wiring` reads the published source, without running it, and returns the classes in the order to create them:

```ts
import { wiring } from '@gunesis-game/pnpm-plugin-cf-infra/pnpmfile.mjs';

wiring('/path/to/lobby');
// [
//   { name: 'Players', file: 'src/players.ts', takes: [] },
//   { name: 'App', file: 'src/app.ts', takes: ['Players'] },
// ]
```

Each class is the only export of its file. `takes` lists what to pass to the constructor: `Mount`, or a class from earlier in the list. Use it after `check`; it throws an error if the classes have problems. Only the `Bootstrap` class is in the package's `exports`, so load the others by their path.

An app is stateful if that list has more than one class. For a stateful app, the root:

- runs one instance at a time, and sends every request to it
- creates every `Stateful` class, calls `restore` on those that have saved data, and only then creates the `Bootstrap` class
- decides when to save, calls `save` on all `Stateful` objects together, without waiting in between, and copies what they return at once
- keeps the data of each class under the name of the class

The root also decides how apps are deployed, together or separately, within these limits:

- It may run a stateless app as `stateful`. It must refuse to deploy a stateful app as `stateless`, and fills in `state` in `Mount` to match.
- It uses the path in `pathUrl` as it is, on the host it chooses, or refuses to deploy the app, for example because another app already has that path on the same host. It only gives the app requests below that path.
- It creates the `Mount` once, when the app is deployed. The values cannot be changed afterwards: assigning, adding, replacing or deleting a property throws an error, and `pathUrl` gives a new `URL` each time it is read.

A published app has `cfInfra.contract` in its `package.json`: the version of this package that configured it. To check a published package, give `check` its folder. It returns a list of problems, which is empty if the package complies. It reads the package as it was published, and does not change or run it.

```ts
import { check } from '@gunesis-game/pnpm-plugin-cf-infra/pnpmfile.mjs';

const problems: string[] = check('/path/to/package');
```

Versions follow semantic versioning. A change that makes existing apps stop working or no longer comply raises the major version, or the minor version before 1.0.0. A new property in `Context` is not such a change. `check` accepts apps made for its own version, or for an older one without such a change in between. It refuses apps made for a newer version, so update the root first.

## Develop

```sh
pnpm run test
pnpm run build
```

`build` writes the publishable package to `dist/`.

To publish to GitHub Packages, raise `version` in `package.json`, push to `main`, and start the **Publish** workflow from the repository's Actions page. It runs the tests first, and fails if that version already exists.

The pnpm version in `packageManager` must be older than `minimumReleaseAge`, because pnpm would otherwise refuse to run in every configured project. `build` looks up its age on npmjs and fails if it is too new.
