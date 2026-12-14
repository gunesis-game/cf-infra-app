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

3. Declare in `package.json` where the app is mounted. Until you have done this and step 5, every later pnpm command fails.

   ```json
   "cfInfra": {
     "pathUrl": "https://app.invalid/lobby/"
   }
   ```

   Only the path is used, and it must end in `/`. An app that wants no path of its own uses `/`. The host is a placeholder: the root chooses the real one, whatever you write here.

   Keep the `contract` that the plugin wrote there. To change the path, publish a new version.

4. If the app keeps data, describe it in `src/`. It is stored for the app, which has no code for that. An app can describe any number of kinds of data.

   ```ts
   // src/orders.ts
   import type { Stateful } from '../config/stateful.ts';

   export interface Orders extends Stateful<{ product: string }> {}
   ```

5. Implement `Bootstrap` in a class in `src/`, or one of the two interfaces that extend it if the app is on a [channel](#channels). It decides who answers a request.

   ```ts
   // src/app.ts
   import type { Bootstrap } from '../config/bootstrap.ts';
   import type { Context } from '../config/context.ts';
   import type { Mount } from '../config/mount.ts';
   import type { Orders } from './orders.ts';

   export class App implements Bootstrap {
     readonly #mount: Mount;
     readonly #orders: Orders;

     constructor(mount: Mount, orders: Orders) {
       this.#mount = mount;
       this.#orders = orders;
     }

     async handle(context: Context): Promise<Response> {
       const ordersUrl = new URL('orders', this.#mount.pathUrl);
       if (new URL(context.request.url).pathname === ordersUrl.pathname) {
         return this.#orders.handle(context);
       }
       return new Response(`Welcome ${context.identity.email}`);
     }
   }
   ```

The root creates the app and passes the data to its constructor; there is nothing to configure. The constructor:

- takes every interface that extends `Stateful`, [`Hydration`](#saved-data-in-the-apps-own-code) or [`StateStore`](#state-keeper), exactly once, and `Mount` from `config/mount.ts` if it wants that, in any order and nothing else
- names the interface itself as the type, `orders: Orders`, imported from the file that declares it

What belongs to one request goes to `handle`, in one object that is described in `config/context.ts`.

One instance handles many requests, also at the same time, so do not keep anything in its fields that belongs to one request. The root can replace an instance at any moment, and may create any number of them, also at the same time. Any of them may get a request, and they do not share their fields. Only the data behind `Stateful` objects is kept, and it is the same for every instance. The one exception is an app that takes a [`StateStore`](#state-keeper): at most one instance of it uses the same folders at a time.

### Data

The description of an item has only text (`string`), numbers, booleans, lists of those (`string[]`), and optional fields (`note?: string`). It cannot have the fields `id` and `user`, because those are added to every item.

`handle` of a `Stateful` object looks at the method and at `id` in the query, never at the path, so an app can use any path for it. Items are sent and returned as JSON.

| Request | Answer |
|---|---|
| `GET` | All items that the user may see, each with its `id` and the `user` who added it, both text |
| `GET ?id=1` | One item |
| `POST` | Adds an item |
| `PUT ?id=1` | Replaces an item |
| `DELETE ?id=1` | Removes an item |

An item that does not match the description gets `400`, and an unknown `id` gets `404`. `403` means that the state keeper refuses this user, so expect it for every request. `503` means that the data cannot be reached now.

- **The [state keeper](#state-keeper) decides who may read, add, change or remove which item.** Its rules can depend on stored data, such as "only the user who added an item may change it". An app cannot tell the state keeper about rules of its own, but it can refuse a request before it hands it over, for example because of who is asking.
- To look at the body of a request before handing it over, read a clone, `context.request.clone()`, because a body can only be read once.
- The name of the interface identifies its data, so a renamed one starts empty.
- A new version of an app can find items that an older version stored, which may not match its description.

### Saved data in the app's own code

A `Stateful` object answers whoever sent the request. If the app itself needs the saved items, for example to continue where it was before a restart, declare that too:

```ts
// src/saved-orders.ts
import type { Hydration } from '../config/hydration.ts';
import type { Orders } from './orders.ts';

export interface SavedOrders extends Hydration<Orders> {}
```

The constructor takes it like the rest, `savedOrders: SavedOrders`, and `handle` returns the items:

```ts
const orders = await this.#savedOrders.handle(context);
return new Response(`You can see ${orders.length} orders, the first for ${orders[0]?.product ?? 'nothing'}`);
```

- These are all items that the user may see, each with its `id` and `user`, the same ones as a `GET` without `id` gives.
- Pass the same `context` that the app's `handle` got, not a copy. Only who the user is matters. The method, URL and body of the request do not, and the body is not read, so the same `context` can still go to a `Stateful` object.
- Ask again for every request, instead of keeping the items in a field. Another user may see other items, and another instance may have changed them. So the app does not need to know whether it was restarted.
- **An empty list means that there are no items. If they could not be brought back, `handle` throws an error**, also if the state keeper refuses this user. Do not start again with empty data then, because the items may still exist. If the app does not catch the error, the root answers `403` if the state keeper refused, and otherwise `503`.
- Each interface that extends `Stateful` can have one of these, and needs none if the app only hands requests over.
- Saving works as before, with the request that the app got. There is no way yet to save something that the app works out itself.

### Channels

An app normally only gets requests for its own address. A channel also delivers messages to the running instances of an app that are subscribed to it, wherever they are. The author declares that, by implementing one of these instead of `Bootstrap`:

| | `GroupChannel` | `HubChannel` |
|---|---|---|
| Subscribers | Any number | One at a time. A second one is refused as long as the first is there |
| A message goes to | Every subscriber | That subscriber |
| The answer | The first one. Later ones are dropped | The one of that subscriber |

```ts
import type { Context } from '../config/context.ts';
import type { GroupChannel } from '../config/group-channel.ts';

export class App implements GroupChannel {
  async handle(context: Context): Promise<Response> {
    return new Response(`Hello ${context.identity.email}`);
  }
}
```

- The class implements exactly one of `Bootstrap`, `GroupChannel` and `HubChannel`, so an app is on one channel at most. With `Bootstrap` it is on none.
- There are no other methods. A message is a request that arrives through `handle`, and the rest of the class is as described above.
- **`context.identity` is the sender**, verified by the root and never taken from the message. That can be someone else than the user of the place where the app runs, so the app decides whether to act.
- A channel only has rules for delivery. It does not say what an app does with a message, and it is not tied to users or places: everyone who is subscribed gets it. What a channel is called, and when a running app is subscribed, is up to the root.
- Nothing is kept. If nobody is subscribed, the sender is told so at once, and the message is not delivered later.
- **With a `GroupChannel`, every subscriber handles the message**, so work that changes something can happen more than once. If each of them adds an item, there are as many items as subscribers. Dropping an answer does not undo that.
- Every subscriber of a `GroupChannel` sees the whole message and who sent it.
- A second instance of an app with a `HubChannel` is only refused by the channel. It runs, and answers its own pages.

### State keeper

The data of all apps is kept by one running app, the state keeper. Most projects cannot be it, and skip this section. An app that takes a `Stateful` wants to keep data; an app that takes a `StateStore` can keep it. Its class implements [`HubChannel`](#channels). It is otherwise an app like any other, with a `pathUrl`, and pages of its own if it wants them.

**An app is the state keeper because it runs, not because it is installed.** Any number of apps may take a `StateStore`, and whoever runs one decides which. All of them are on the same channel, so the rule of `HubChannel` decides who the state keeper is: the one subscriber. While it runs, another one that is started does not take its place, whether that is the same app somewhere else or a different one. The other one gets no requests for data, but still answers its own pages. If none runs, there is no state keeper, and the data cannot be reached.

`StateStore` only brings the requests. How the data is kept, in JSON files, SQLite or anything else, is the decision of the author. Because an app cannot reach anything outside itself unless the root lets it, the author declares what it needs for that:

```ts
// src/files.ts
import type { Folder } from '../config/folder.ts';
import type { StateStore } from '../config/state-store.ts';

export interface Files extends StateStore<{ data: Folder; backup: Folder }> {}
```

`data` and `backup` are names that this author chose. Another one could need one folder, or nothing: `StateStore<{}>`. `Folder` is the only kind of need. A package can have one such interface.

```ts
// src/file-store.ts
import type { Context } from '../config/context.ts';
import type { HubChannel } from '../config/hub-channel.ts';
import type { Files } from './files.ts';

export class FileStore implements HubChannel {
  readonly #files: Files;

  constructor(files: Files) {
    this.#files = files;
  }

  async handle(context: Context): Promise<Response> {
    const state = this.#files.describe(context);
    if (state === undefined) return new Response('A page of this app itself');
    // Answer the request for an item of state.name of state.app, with files in this.#files.needs.data.path.
  }
}
```

Call `describe` first, with the same `context` that `handle` got and not a copy. The URL of a request for data is the one that the other app got, so its path says nothing about what to do. If `Hydration` asks for all items, that is an ordinary `GET`. In an app that is not the state keeper now, `describe` always returns `undefined`.

The state keeper:

- answers requests for data as described under [Data](#data), except for `503`, which the root answers if it cannot reach the state keeper
- checks items against `state.fields`, adds `id`, and takes `user` from `context.identity`
- decides what that user may do, from `context.identity`, `state` and its own data, and answers `403` if it refuses. A `GET` of all items can leave out those that the user may not see
- keeps the data of every combination of `state.app` and `state.name` apart
- can read what its earlier versions wrote
- makes backups, and can restore them

**Only the app itself reads and writes its folders.** The root makes sure that each folder exists, and is the same one after a restart and for the next version, as long as the app runs in the same place. It never looks at what is in it, so nothing is checked, moved or backed up unless the app does it.

**It must survive a sudden stop.** It can be stopped at any moment, also in the middle of a write, for example when the computer shuts down. So use a database that is made for that, or write a new file and then rename it over the old one.

A need is identified by its own name. Renaming `data` gives an empty folder, while renaming the interface `Files` loses nothing.

At most one instance uses the same folders at a time, also while a new version is deployed, so the app can use a mechanism that allows only one writer. At most one instance gets the requests for data. It can still get many requests at the same time, and answers its own pages too. An instance that is not the state keeper, for example one that someone opened in a second place to see its pages, has folders of its own.

Folders belong to the place where the app runs. Whoever runs it in another place, or runs a different app as the state keeper, starts with the data that is there, which can be none. Moving data is not covered, because each app decides its own file format.

### Addresses

`mount.pathUrl` is the app's real address, with the declared path and the root's host. Use it to build links: `new URL('list', mount.pathUrl)`. `request.url` is the real URL too, including the path, and the app only gets requests below its path, apart from messages on its [channel](#channels), such as the requests for data that the state keeper gets. Do not store or hard-code the host, because the root may choose another one in a later deployment.

The root decides which module formats it accepts, in the project and in its dependencies, and may refuse an app when it builds it. The plugin does not check this.

Commit everything the plugin writes, including `config/cf-infra.json`. A later version uses that file to clean up what it no longer needs.

## What it manages

This package is the authority for everything below, and applies it on every pnpm command. The rest of the project's files and settings are left alone.

The registries and workspace settings are fixed. If a command-line option, environment variable or user setting would change one, such as `--registry`, the command fails. A plugin cannot act when pnpm does not run it, so this does not cover `--ignore-pnpmfile`, commands that only look up or run other packages, such as `pnpm view` and `pnpm dlx`, or installing this plugin itself with `pnpm add --config`.

| In the project | Managed |
|---|---|
| `config/*.ts` | The interfaces. They must not be edited. |
| `package.json` | `type`, `engines` and `packageManager` are inherited from this package. `exports` is generated from the class in `src/` that implements `Bootstrap`, `GroupChannel` or `HubChannel`, always as `./bootstrap`; the root finds the interfaces that extend `Stateful`, `Hydration` or `StateStore` itself. `cfInfra.contract` is the version of this package; the rest of `cfInfra` is the author's. `src` and `config` are always in `files`; add anything else the package needs. `publishConfig.access` is inherited too, and registries in `publishConfig` are removed. |
| `pnpm-workspace.yaml` | Every setting in this repository's file. `registry`, `registries` and `namedRegistries` are removed. |
| `.npmrc` | Every setting in this repository's file. All other registries are removed. It must never contain a token. |

pnpm fails with an explanation if the project:

- has a `bin` entry or a `start` script
- has no class that implements `Bootstrap`, `GroupChannel` or `HubChannel`, or two, or one that implements more than one of them
- has such a class whose constructor breaks the rules above, or that extends another class without a constructor of its own
- exports anything else from the file of that class
- has an interface that extends `Stateful`, `Hydration` or `StateStore` and is not exported with `export interface`, has members of its own, extends anything else, describes its items or needs in another way than above, or has the name of another such interface or of one in `config/`
- has an interface that extends `Hydration` and does not name one interface of the same package that extends `Stateful`, or two that name the same one
- has two interfaces that extend `StateStore`, or has one while its class does not implement `HubChannel`
- has a class that implements `Stateful`, `Hydration` or `StateStore`, or an interface that extends one of them. Tests (`*.test.ts`) may have one, as a stand-in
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

An app only implements `Bootstrap`, or `GroupChannel` or `HubChannel`, which extend it. The root implements all other interfaces, including `Stateful`, `Hydration` and `StateStore`. An app may have its own classes that implement those, except these three, for example to wrap the logger, but the root never sees them.

The root creates the app. Its types are gone when the code runs, so `wiring` reads the published source, without running it:

```ts
import { wiring } from '@gunesis-game/pnpm-plugin-cf-infra/pnpmfile.mjs';

wiring('/path/to/lobby');
// {
//   app: { name: 'App', file: 'src/app.ts', takes: ['Mount', 'Orders', 'SavedOrders'] },
//   stateful: [{
//     name: 'Orders',
//     file: 'src/orders.ts',
//     fields: [{ name: 'product', type: 'string', list: false, optional: false }],
//   }],
//   hydration: [{ name: 'SavedOrders', file: 'src/saved-orders.ts', stateful: 'Orders' }],
// }

wiring('/path/to/state-keeper');
// {
//   app: { name: 'FileStore', file: 'src/file-store.ts', takes: ['Files'] },
//   channel: 'hub',
//   stateful: [],
//   hydration: [],
//   stateStore: {
//     name: 'Files',
//     file: 'src/files.ts',
//     needs: [{ name: 'data', kind: 'Folder' }, { name: 'backup', kind: 'Folder' }],
//   },
// }
```

`channel` is `'group'` for a `GroupChannel`, `'hub'` for a `HubChannel`, and absent for an app that is on no channel. `takes` lists what to pass to the constructor: `Mount`, or the names of the interfaces in `stateful`, `hydration` and `stateStore`. Only an app that takes a `StateStore` has a `stateStore`. It says what to pass to the constructor, not that the app is the state keeper. For a list, `type` is the type of what is in it. Use `wiring` after `check`; it throws an error if the app has problems.

The root may create any number of instances of any app, also at the same time, and send a request to any of them. The exception is an app that takes a `StateStore`: at most one instance for the same folders. If `stateful` is not empty, the root:

- creates an object for each interface, and passes them to the constructor
- lets the `handle` of that object pass the request on to the `handle` of the state keeper, and remembers for that `context` the `StateDescription`: the name of the app's package, and the `name` and `fields` from `wiring`. It never takes these from the request
- answers `503` if there is no state keeper or it cannot be reached
- lets every instance of the app reach the same state keeper
- passes on the `Identity` it verified, and the answer of the state keeper, including a `403`. It never decides what a user may do with the data

For each interface in `hydration`, the root also creates an object and passes it to the constructor. Its `handle` only transports the items. The root:

- sends the state keeper a new `GET` request, with the URL of the app's request without its query, and without its headers and body. It leaves the app's request unread
- makes a `Context` for that with the `Identity` it verified, and remembers for it the `StateDescription` of the interface that `stateful` names. It refuses a `context` that it did not make itself, so an app cannot ask as another user
- returns the items of a `200` as the state keeper gave them. It never chooses, checks, changes or keeps them
- throws an error for anything else, and if there is no state keeper or it cannot be reached. If the app does not catch that, the root answers `403` if the state keeper refused, and otherwise `503`

So `StateStore` and the state keeper need nothing for this.

If there is a `channel`, the root delivers messages to the instances that are subscribed, through their `handle`. It decides what the channel is called and when a running app is subscribed. The root:

- gives a message to every subscriber of a `'group'`, returns the first answer to the sender, and drops later ones
- lets a `'hub'` have one subscriber at a time, gives it every message, and returns its answer. It refuses a second one as long as the first is there, and still lets that one answer its own pages
- passes the sender in `context.identity`. It verifies who that is, and never takes it from the message
- tells the sender at once if nobody is subscribed, and does not keep the message
- does not deliver messages to an app without a `channel`

An app that takes a `StateStore` is always on a `'hub'`, and the root puts all of these apps on the same one. Its subscriber is the state keeper, and the requests for data are messages on it. So an app becomes the state keeper when it runs, if there is none yet. The root:

- installs any number of packages with a `stateStore` in their `wiring`, and treats them alike. It does not report that as a problem, and does not choose: whoever runs one does
- applies the rule of the `'hub'` to all of them together, so at most one instance is the state keeper
- makes sure that at most one instance uses the same folders at a time, also while it deploys a new version. It lets requests that are being answered finish first, but not without a limit
- passes an object for that interface to the constructor of every instance. Its `describe` returns the description that the root remembered for a `context`, and `undefined` for any other, so nobody can imitate a request of another app
- gives it in `needs` what `stateStore.needs` lists, under the same names. For a `Folder` that is the path of a folder that exists, the same one for that name after a restart and for the next version in the same place, and that no other app can reach. An instance that is not the state keeper gets folders of its own
- never reads, writes, checks, moves or backs up what is in a folder, and does not delete it when the app is updated or removed
- decides where the folders are in the place where the app runs, and how requests reach the state keeper

The root also decides how apps are deployed, together or separately, within these limits:

- It uses the path in `pathUrl` as it is, on the host it chooses, or refuses to deploy the app, for example because another app already has that path on the same host. It only gives the app requests below that path.
- It decides the values in `Mount` when the app is deployed, and they are the same for every instance. They cannot be changed afterwards: assigning, adding, replacing or deleting a property throws an error, and `pathUrl` gives a new `URL` each time it is read.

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
