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

4. If the app sends something to other apps, declare in `src/` which [channel](#messages) it goes to. The root implements it, so the app has no code for that. If the app keeps something itself, ask for a [folder](#folders), or for [files](#files-of-the-user) that follow the user to every place or that everyone on a channel has together, in the same way.

   ```ts
   // src/notes.ts
   import type { StateProducer } from '../config/state-producer.ts';

   export interface Notes extends StateProducer<'notes'> {}
   ```

5. Implement `Bootstrap` in a class in `src/`, or one of the two interfaces that extend it if the app is on a [channel](#channels) itself. It answers the requests.

   ```ts
   // src/app.ts
   import type { Bootstrap } from '../config/bootstrap.ts';
   import type { Context } from '../config/context.ts';
   import type { Mount } from '../config/mount.ts';
   import type { Notes } from './notes.ts';

   export class App implements Bootstrap {
     readonly #mount: Mount;
     readonly #notes: Notes;

     constructor(mount: Mount, notes: Notes) {
       this.#mount = mount;
       this.#notes = notes;
     }

     async handle(context: Context): Promise<Response> {
       const helloUrl = new URL('hello', this.#mount.pathUrl);
       if (new URL(context.request.url).pathname === helloUrl.pathname) {
         const answer = await this.#notes.produce(context, 'hello');
         return answer ?? new Response('Nobody is listening', { status: 503 });
       }
       return new Response(`Welcome ${context.identity.email}`);
     }
   }
   ```

The root creates the app and passes these objects to its constructor; there is nothing to configure. The constructor:

- takes every interface that extends `StateProducer`, `StateConsumer`, `Folder`, `UserFiles`, `SharedUserFiles` or `ChildProcesses`, exactly once, and `Mount` from `config/mount.ts` if it wants that, in any order and nothing else
- names the interface itself as the type, `notes: Notes`, imported from the file that declares it

What belongs to one request or message goes to `handle`, in one object that is described in `config/context.ts`.

One instance handles many requests, also at the same time, so do not keep anything in its fields that belongs to one request. The root can replace an instance at any moment, and may create any number of them, also at the same time. Any of them may get a request, and they do not share their fields. Only what is in a [folder](#folders), in [files of the user](#files-of-the-user) or in [shared files](#shared-files) is kept. An app that takes a folder is the exception: at most one instance of it uses the same folder at a time.

### Messages

Apps only exchange messages. A message goes to a channel, and carries whatever the sender put in it, the state. The contract says who gets it, and nothing about what is in it or what it is for. Two authors who exchange messages agree on the form themselves, for example in a package that both use. The root can also pass on messages from another program, one that is not an app and that a user has signed in to. They arrive like any other.

**To send**, declare an interface that names the channel, as in step 4. `produce` sends the state, text or bytes of any form:

```ts
const answer = await this.#notes.produce(context, 'hello');
```

- It returns the answer of the subscriber, a `Response`, which can be anything, also one with an error status.
- **It returns `undefined` if nobody is subscribed.** Nobody got the state then, and it is not kept.
- It throws an error if somebody is subscribed but no answer came, for example because the subscriber stopped. It may have handled the state or not.
- **The sender is always the user who is signed in where the app runs.** For an ordinary request, that is the user of its `context`. With the context of a message, it is not whoever sent that one, so an app cannot send on as somebody else. It can say in the state who something came from, but to the one who gets it that is only a claim by the app.
- Pass the same `context` that `handle` got, not a copy.
- An app can have any number of these interfaces. It does not have to be on a channel itself, and does not know whether this one is a group or a hub.

**To get** what is sent to the app's own [channel](#channels), declare a consumer. An app has at most one, and only if it is on a channel:

```ts
// src/incoming.ts
import type { StateConsumer } from '../config/state-consumer.ts';

export interface Incoming extends StateConsumer {}
```

```ts
// src/app.ts
import type { Context } from '../config/context.ts';
import type { HubChannel } from '../config/hub-channel.ts';
import type { Incoming } from './incoming.ts';

export class App implements HubChannel<'notes'> {
  readonly #incoming: Incoming;

  constructor(incoming: Incoming) {
    this.#incoming = incoming;
  }

  async handle(context: Context): Promise<Response> {
    const state = await this.#incoming.consume(context);
    if (state === undefined) return new Response('A page of this app itself');
    return new Response(`Got it, ${context.identity.email}`);
  }
}
```

- `consume` returns what was sent, unchanged: text as text, and bytes as bytes. It returns `undefined` only for an ordinary request to the app's own address. Empty text is a message too, so compare with `undefined`.
- What `handle` returns is the answer.
- **`context.identity` is the sender**, the user who is signed in where the sending app runs. For a message that no app sent, it is the user who signed in to the program that sent it. The root verifies it in the same way for both, so an app can rely on it to decide what is allowed.
- **`context.senderApp` is information, not proof.** It is the name of the package of the app that sent the message, as filled in by the place where that app runs. It cannot be verified from elsewhere, so never decide what is allowed because of it.
- **`context.senderApp` is `undefined` for a message that no app sent**, and also for an ordinary request. So it does not tell whether something is a message: use `consume` for that.
- The root takes neither from the state, and an app cannot set them. Nobody has checked the state itself, so check it before using it.
- `context.request` says nothing about a message: it is a `POST` to the app's own address, without a body.
- **It does not fetch anything.** An app gets what is sent while it is subscribed, and the root keeps nothing. An app that wants something back after a restart sends a message, and an app that kept it can answer.

An app can do both at the same time.

### Channels

An app normally only gets requests for its own address. A channel also delivers messages to the running instances of an app that are subscribed to it, wherever they are. The author declares that, by implementing one of these instead of `Bootstrap`, with a name for the channel:

| | `GroupChannel<'notes'>` | `HubChannel<'notes'>` |
|---|---|---|
| Subscribers | Any number | One at a time. A second one is refused as long as the first is there |
| A message goes to | Every subscriber | That subscriber |
| The answer | The first one. Later ones are dropped | The one of that subscriber |

- The class implements exactly one of `Bootstrap`, `GroupChannel` and `HubChannel`, so an app is on one channel at most. With `Bootstrap` it is on none. Any kind of app can choose any of them.
- **The author chooses the name**, a fixed text between quotes, without a backslash. Apps that use the same name are on the same channel, whatever package they come from. So a `HubChannel` only excludes others with the same name.
- A name is either a group or a hub at any moment. While a running app is subscribed to it as one kind, a subscriber of the other kind is refused. This cannot be checked before the apps run.
- An app that is refused, for either reason, is only refused by the channel. It runs, and answers its own pages.
- There are no other methods, besides the optional [`beforeStop`](#before-a-stop). A message arrives through `handle`, like a request, and the rest of the class is as described above.
- The sender can be someone else than the user of the place where the app runs, so the app decides whether to act.
- A channel only has rules for delivery. It is not tied to users or places: everyone who is subscribed gets the message, including apps of other authors that use the same name. When a running app is subscribed is up to the root.
- **With a `GroupChannel`, every subscriber handles the message**, so work that changes something can happen more than once. Dropping an answer does not undo that. Every subscriber also sees the whole message and who sent it, and the app that sent it gets it too if it is subscribed.
- The first answer of a group wins, also if it is from a subscriber that has nothing to say. To ask one app for something, such as what it kept, a `HubChannel` is the better choice.

### Folders

An app that wants to keep something asks for a folder. Any app can, whatever it uses it for, and whether or not it is on a channel:

```ts
// src/data.ts
import type { Folder } from '../config/folder.ts';

export interface Data extends Folder {}
```

The constructor takes it like the rest, `data: Data`, and `data.path` is the full path of a folder that exists. An app can have any number of them. How it keeps things there, in JSON files, SQLite or anything else, is the decision of the author.

- The name of the interface identifies the folder, so a renamed one starts empty. It is the same folder after a restart and for the next version, so a new version must be able to read what an older one wrote.
- **Only the app itself reads and writes its folders.** No other app can reach them. The root never looks at what is in them, so nothing is checked, moved or backed up unless the app does it. The one exception is a file that the app itself copies with `fetch` or `save`, see [Files of the user](#files-of-the-user).
- **It must survive a sudden stop.** The app can be stopped at any moment, also in the middle of a write, for example when the computer shuts down. So use a database that is made for that, or write a new file and then rename it over the old one.
- At most one instance uses the same folder at a time, also while a new version is deployed, so the app can use a mechanism that allows only one writer. It can still get many requests at the same time.
- A folder belongs to the place where the app runs. In another place, the app has another one.

An app that keeps what other apps send is nothing special: it has a consumer and a folder.

### Files of the user

What belongs to the user, and not to the place where the app runs, goes in files of the user: a note or a photo saved in one place is there when the same user opens the same app in another one. The app declares them in the same way:

```ts
// src/journal.ts
import type { UserFiles } from '../config/user-files.ts';

export interface Journal extends UserFiles {}
```

The constructor takes it like the rest, `journal: Journal`. Each member takes the `context` that `handle` or [`beforeStop`](#before-a-stop) got:

```ts
// Text
const text = await this.#journal.read(context, 'meeting-notes.md'); // undefined if there is no such file
await this.#journal.write(context, 'meeting-notes.md', `${text ?? ''}\n- one more`);

// Any file, copied from and to a folder of the app
await this.#journal.save(context, 'holiday/photo.png', join(this.#data.path, 'photo.png'));
const found = await this.#journal.fetch(context, 'holiday/photo.png', join(this.#data.path, 'copy.png'), 20_000_000); // false if there is no such file

const files = await this.#journal.list(context); // [{ path: 'holiday/photo.png', size: 81234 }, ...], in no particular order
await this.#journal.remove(context, 'meeting-notes.md'); // nothing happens if it is not there
```

- **They belong to the user who is signed in where the app runs**, the same user that a producer sends as, also for the context of a message from somebody else. The same app gets the same files in every place where that user runs it.
- **Only the app itself reaches them.** The name of the interface identifies them, so a renamed one starts with no files. An app can have any number of them.
- **Any file**, text or binary, of any size, kept and returned exactly as it was. A large file does not fit in memory, so `fetch` and `save` copy it to and from a [folder](#folders), and an app that uses them needs one. The last argument of `fetch` is how many bytes the app accepts.
- **`read` and `write` are for text** of any kind: notes, Markdown, JSON, CSV or code. It must be well-formed Unicode, and at most 10 000 000 bytes as UTF-8. They work on the same files as `fetch` and `save`, but `read` refuses a file that is larger or that is not text.
- **A path** has one or more parts joined by `/`, such as `holiday/photo.png`. Each part has at most 32 characters: lowercase letters and digits, in words joined by single hyphens, and at most one extension, such as `meeting-notes.md`, `settings.json` or `2026-12-17`. There are no folders to create or remove, and `holiday` can be a file as well.
- **`fetch` and `save` only use the app's own folders.** They take a full path inside one. Any other is refused with an error, also one that leads outside through a link. The folder that a fetched file goes in must exist.
- A wrong path, text that is too long or not text, and a context that the root did not make, are refused with an error.
- **Whole or not at all.** When two places write the same path, the last complete write wins. Until `fetch` resolves, nothing new is in the folder, and a file that was there stays. Any number of instances may use the same files at the same time.
- **Do not save a file that is still written to**, such as the one of an open database, but a copy of it. If it changes during the copy, `save` throws an error.
- **Every place sees a change at once.** Once `write`, `save` or `remove` has resolved, every other member in any place sees that file, or the lack of it, or the result of a later change.
- **The space can run out.** The contract sets no limit on the number of files or their total size, but a root may have one for each user.
- `fetch` and `save` can take long, and have no time limit for a copy that goes on.

When the root cannot do what the app asks, it throws an error with a `reason`, which `config/user-files-error.ts` describes. The app learns nothing more, and the rest of it goes on working.

| `reason` | Meaning | What the app can do |
|---|---|---|
| `'not-allowed'` | The user has not allowed the root to keep their files, or that permission has ended | Tell them to allow it where they signed in |
| `'full'` | For `write` and `save`, the root keeps no more. For `fetch`, there is no space where the app runs | Ask the user to remove files, or remove some itself. Trying again does not help before that |
| `'changed'` | Only for [shared files](#shared-files): somebody else changed or removed the file | Read it again, and make the change again or ask the user |
| `'too-large'` | More bytes than the app accepts, or than a text can have | Ask the user, or use `fetch` instead of `read` |
| `'unavailable'` | Anything else, also when the file changed during a `save` | Try again later, or tell the user |

`'unavailable'` can be true for one file while the others work, because a root may keep the contents where they cannot always be reached. `list` still has that file. So an app must be able to go on without it.

### Shared files

Files that belong to everyone on the app's [channel](#channels) have the same members, and an interface of their own. So what is shared is explicit, and an app cannot share a file by mistake:

```ts
// src/album.ts
import type { SharedUserFiles } from '../config/shared-user-files.ts';

export interface Album extends SharedUserFiles {}
```

Everything under [Files of the user](#files-of-the-user) about texts, paths, folders and errors is true for them too. This is different:

- **Who gets them:** every app on the same channel that declares an interface with the same name, whatever package it comes from, for every user and in every place. So the authors on a channel agree on that name too. An app that the channel refuses as a subscriber still gets them.
- **Only an app on a channel can have them**, so its class implements `GroupChannel` or `HubChannel`.
- **They belong to nobody.** Everyone can read, change and remove them, and a path is one file for everyone. Saving a file here gives it away. Nobody has checked what is in a file, so check it before using it.
- **Who saved a file last, and when,** is in `list`, as `savedBy` and `savedAt`. It is the user who was signed in where that app ran, as verified by the root. It is information, and gives no rights.
- **Nobody overwrites a change that they have not seen.** `read`, `fetch` and `list` give a `revision`, a text that stands for the file as it is at that moment and says nothing else. `write`, `save` and `remove` take the one that the change was made from, or none for a new file. If the file has another one by then, they throw an error with the reason `'changed'`, and nothing is written or removed. `write` and `save` return the new revision, for the next change.

```ts
const plan = await this.#album.read(context, 'plan.md'); // { text, revision }, or undefined
const next = await this.#album.write(context, 'plan.md', `${plan?.text ?? ''}\n- one more`, plan?.revision);
await this.#album.write(context, 'plan.md', 'all new', next);

const revision = await this.#album.fetch(context, 'holiday/photo.png', path, 20_000_000); // or undefined
await this.#album.save(context, 'holiday/photo.png', path, revision);

const [file] = await this.#album.list(context); // { path, size, revision, savedBy: { user, email }, savedAt: Date }
await this.#album.remove(context, file.path, file.revision);
```

There is no news of changes: an app with shared files is on a channel, so it can send a message there. There are no earlier versions of a file, no rights for single users, and no progress of a copy. How and where the root keeps files, and how they get from one place to another, is its own business.

### Child processes

An app that has to run another program, such as a compiler or a program that it built, asks for permission and names the programs. An app that does not ask cannot start any.

```ts
// src/programs.ts
import type { ChildProcesses } from '../config/child-processes.ts';

export interface Programs extends ChildProcesses<
  | 'package:@example/python/python.exe'   // in a package that the app depends on
  | 'package:@example/compiler/'           // every program in this folder of a package, and in the ones below it
  | 'folder:Builds/*/engine.exe'           // in a Folder of the app, for what it builds itself
> {}
```

The constructor takes it like the rest, `programs: Programs`. It has no members: the app starts the programs itself, with `node:child_process`, and Node.js finds the ones in packages:

```ts
const python = fileURLToPath(import.meta.resolve('@example/python/python.exe'));
const child = spawn(python, ['build.py'], { cwd: this.#builds.path });
```

- An app has at most one of these. The names are fixed texts between quotes, with forward slashes. `*` stands for any characters in one part of the path, and a text that ends with `/` names everything in that folder.
- **The list covers everything that runs because of the app**, also what its programs start themselves. A compiler starts several others, and each has to be named. So does what a user can make a program do, such as opening a web page from its Help menu: name it, or switch that off.
- **The root ends any other program at once, and stops the app too.** It is a planned stop, so the app gets [`beforeStop`](#before-a-stop), and starts again when it is next used. The log says which program it was.
- **A program is named by where it is.** One with the same name in another place is not on the list.
- **`package:` is the normal case.** The package must be in the `dependencies` of the app, so add it before you name it. It has to contain the program itself, because install scripts do not run. A package for one operating system says so in its `os` and `cpu`. Installed packages are not changed, so a program that writes next to itself has to be told not to, or be copied to a [folder](#folders) first.
- **`folder:` is only for what the app makes itself**: a program that it built, or put together from several packages.
- **A program of the operating system cannot be named**, such as `cmd.exe` or PowerShell. Start programs directly, and not through a shell: no `exec`, and no `shell: true`. What the operating system starts by itself, such as `conhost.exe` on Windows, needs no name.

**An app is busy as long as one of its programs has not ended.** The root sees that itself. It puts off a stop that can wait, such as the one for a new version, until the app is not busy, and shows the user that it waits. There is no longest time, so end programs that are not needed any more. If the user closes or restarts the root meanwhile, it asks first.

**The app ends its programs, and leaves none behind.** Ask a program to finish in the way that it understands, such as by closing its input, wait, and end it by force only if it does not. Make sure that what it started is gone too. On Windows, `kill()` is always by force, with any signal, and does not end what the program started. For a stop that cannot wait, do this in `beforeStop`. What is left when the instance has ended is ended by the root and logged. That is a safety net, not a way to clean up.

**What this does not protect against**, for authors and for whoever reviews an app:

- The list limits which programs run, not what they do. A child process is not held to the limits of the app: it can read, write and connect to whatever the user of that place can.
- A program that runs scripts, such as Python, does whatever its script says. A program that the app built itself is new each time.
- A program can ask the operating system to start another one for it. That is not a child process of the app, and the root may not see it.

So review an app that asks before it is published. The list shows what to look at.

### Before a stop

An app that does work no request waits for, such as writing to the files of the user in the background, can finish it before a planned stop by giving its class a `beforeStop` method. It is optional: an app without one works as before.

```ts
async beforeStop(context: StopContext): Promise<void> {
  this.#accepting = false;
  await this.#upload; // the one that is running already
  if (this.#changed) await this.#journal.write(context, 'tree.json', this.#tree());
}
```

- The root calls it once for an instance, before it stops, restarts or replaces it as planned, also for a new version.
- From then on the instance gets no new requests or messages. The ones that it is handling may finish, also while `beforeStop` runs.
- `context` is described in `config/stop-context.ts`. The root made it, so the files of the user, shared files, `produce` and `consume` accept it until `beforeStop` settles or the grace period is over. `identity` is the user where the app runs, and `consume` returns `undefined` for it.
- `context.gracePeriod` is how many milliseconds the root waits, and `context.signal` is aborted when that time is over. From then on the root may stop the instance, whether or not it is done.
- A forced stop or a crash can skip it. So keep what is not done in a [folder](#folders) or in files of the user, tell the user or the log when the work did not finish in time, and finish it at the next start.
- A rejection is logged, and the root calls nothing of the instance afterwards.

### Addresses

`mount.pathUrl` is the app's real address, with the declared path and the root's host. Use it to build links: `new URL('list', mount.pathUrl)`. `request.url` is the real URL too, including the path, and the app only gets requests below its path. Do not store or hard-code the host, because the root may choose another one in a later deployment.

The root decides which module formats it accepts, in the project and in its dependencies, and may refuse an app when it builds it. The plugin does not check this.

Commit everything the plugin writes, including `config/cf-infra.json`. A later version uses that file to clean up what it no longer needs.

## Test it locally

To test an app before it is published, run it with the test root of this package, from the project's folder. It is only for testing, and stands in for the real root: it is not part of the contract, and no published app runs on it. All of it is in `src/testing/`.

```sh
node node_modules/.pnpm-config/@gunesis-game/pnpm-plugin-cf-infra/pnpmfile.mjs
```

It reads the working tree, not a published package, and runs it under the rules in [For the root](#for-the-root). It refuses the project if `check` has problems with it. Without Cloudflare, nothing proves that the real root accepts the app's module formats.

- It serves the app at `http://localhost:8787`, below the path in `pathUrl`. `mount.pathUrl` and `request.url` have that host.
- Every request and message has the same test user, without sign-in. It is also the user of every message that an app sends.
- A folder is a real one, in `~/.cf-infra-test/<package>/<interface>`. It is kept between runs.
- On Windows, it warns once about each program that runs because of an app that asks for [child processes](#child-processes) and that no app names, with its full path, also when another program started it. It ends none, and does not wait for the ones that are working when it closes. All apps run in one process, so it compares with the lists of all of them. Elsewhere it cannot watch, and says so at the start. It only watches if one of the apps asks: an app that does not ask can start programs here, but not on the real root.
- Files of the user are kept for the test user, in `~/.cf-infra-test/.user-files/`, also between runs. Another `--user` has other files. They are always allowed, and have no limit of their own, so the reason `'full'` means that the disk is full. The cause of an error with that reason, and of an unexpected one, goes to the console.
- Shared files are in `~/.cf-infra-test/.shared-files/`, one folder per channel and interface name, for the apps of the same test root and for every `--user`. Stop it and start it with another `--user` to try the files of somebody else. Two test roots that run at the same time must not have the same data folder.
- To run several projects together, on their channels, give their folders. The first one that subscribes to a hub gets it, and a project that is refused by its channel still answers its own pages.
- A program that is not an app sends a message with `POST /.cf-infra/channels/<channel>`, and gets the answer. Text arrives as text for a `Content-Type` of `text/*`, JSON or with a `charset`, and as bytes otherwise. The header `cf-infra-delivery` is `answered`, `nobody` (404) when nobody is subscribed, or `no-answer` (502) when no subscriber answered. Requests to that path never reach an app.
- The logger writes to the console, after the name of the package.
- It does not reload the app after a change. `node --watch` restarts it when a file of the app changes.
- `close()`, and `Ctrl+C` or the `SIGTERM` that `node --watch` sends before it restarts, stop the apps as planned: [`beforeStop`](#before-a-stop) runs, new requests get a 503, and requests that are being answered may finish, all within the grace period, 10 seconds by default. A second signal stops at once. Windows cannot send `SIGTERM`, so there a restart by `node --watch` is a forced stop, which skips `beforeStop`.
- With `--fresh`, every instance gets `beforeStop` as soon as it has answered, because the root replaces it then.

| Option | |
|---|---|
| `<folder> ...` | The projects to run. The current folder by default |
| `--port <n>` | `8787` by default. `0` chooses a free one |
| `--user <id>`, `--email <address>` | The test user, `test-user` and `test-user@localhost` by default |
| `--data <folder>` | Where the folders, the files of the users and the shared files are |
| `--clear` | Empties the folders of these projects, and removes the files of every user of them and their shared files, first. Other apps on the channel lose those too |
| `--fresh` | A new instance for every request and message, so that state kept in fields shows up. An app with folders or child processes still has one |
| `--grace <ms>` | How long an instance has for `beforeStop`, and how long `close()` waits at most. `10000` by default |

A test can start it too, with `startTestRoot` from the same file. It returns the root, with `origin`, `send(channel, state)` to send as a program that is not an app, and `close()`:

```ts
// test/app.test.ts
import { startTestRoot } from '../node_modules/.pnpm-config/@gunesis-game/pnpm-plugin-cf-infra/pnpmfile.mjs';

const root = await startTestRoot({
  projects: ['.'],
  port: 0,
  identity: { user: 'u1', email: 'u1@example.test' },
  dataDir: '/tmp/data',
  clear: true,
  freshInstances: true,
  gracePeriod: 1000, // optional, 10000 by default
});
const answer = await root.send('notes', 'hello'); // undefined if nobody is subscribed
await root.close();
```

## What it manages

This package is the authority for everything below, and applies it on every pnpm command. The rest of the project's files and settings are left alone.

The registries and workspace settings are fixed. If a command-line option, environment variable or user setting would change one, such as `--registry`, the command fails. A plugin cannot act when pnpm does not run it, so this does not cover `--ignore-pnpmfile`, commands that only look up or run other packages, such as `pnpm view` and `pnpm dlx`, or installing this plugin itself with `pnpm add --config`.

| In the project | Managed |
|---|---|
| `config/*.ts` | The interfaces. They must not be edited. |
| `package.json` | `type`, `engines` and `packageManager` are inherited from this package. `exports` is generated from the class in `src/` that implements `Bootstrap`, `GroupChannel` or `HubChannel`, always as `./bootstrap`; the root finds the interfaces that extend `StateProducer`, `StateConsumer`, `Folder`, `UserFiles`, `SharedUserFiles` or `ChildProcesses` itself. `cfInfra.contract` is the version of this package; the rest of `cfInfra` is the author's. `src` and `config` are always in `files`; add anything else the package needs. `publishConfig.access` is inherited too, and registries in `publishConfig` are removed. |
| `pnpm-workspace.yaml` | Every setting in this repository's file. `registry`, `registries` and `namedRegistries` are removed. |
| `.npmrc` | Every setting in this repository's file. All other registries are removed. It must never contain a token. |

pnpm fails with an explanation if the project:

- has a `bin` entry or a `start` script
- has no class that implements `Bootstrap`, `GroupChannel` or `HubChannel`, or two, or one that implements more than one of them
- has such a class whose constructor breaks the rules above, or that extends another class without a constructor of its own
- exports anything else from the file of that class
- has such a class on a channel whose name is not a fixed text
- has an interface that extends `StateProducer`, `StateConsumer`, `Folder`, `UserFiles`, `SharedUserFiles` or `ChildProcesses` and is not exported with `export interface`, has members of its own, extends anything else, or has the name of another such interface or of one in `config/`
- has an interface that extends `StateProducer` and does not name its channel with a fixed text
- has an interface that extends `SharedUserFiles`, while its class is on no channel
- calls `fetch` or `save` of a private field whose type is an interface that extends `UserFiles` or `SharedUserFiles`, such as `this.#album.save`, and has no interface that extends `Folder`. Other calls are only refused when they happen
- has two interfaces that extend `ChildProcesses`, or one with a text that cannot be read, a package that is not in `dependencies`, or a folder that no interface of the app declares
- has two interfaces that extend `StateConsumer`, or has one while its class is on no channel
- has a class that implements `StateProducer`, `StateConsumer`, `Folder`, `UserFiles`, `SharedUserFiles` or `ChildProcesses`, or an interface that extends one of them. Tests (`*.test.ts`) may have one, as a stand-in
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

An app only implements `Bootstrap`, or `GroupChannel` or `HubChannel`, which extend it. The root implements all other interfaces, including `StateProducer`, `StateConsumer`, `Folder`, `UserFiles`, `SharedUserFiles` and `ChildProcesses`. An app may have its own classes that implement those, except these six, for example to wrap the logger, but the root never sees them.

The root creates the app. Its types are gone when the code runs, so `wiring` reads the published source, without running it:

```ts
import { wiring } from '@gunesis-game/pnpm-plugin-cf-infra/pnpmfile.mjs';

wiring('/path/to/lobby');
// {
//   app: { name: 'App', file: 'src/app.ts', takes: ['Mount', 'Notes'] },
//   producers: [{ name: 'Notes', file: 'src/notes.ts', channel: 'notes' }],
//   folders: [],
//   userFiles: [],
//   sharedUserFiles: [],
// }

wiring('/path/to/notebook');
// {
//   app: { name: 'Notebook', file: 'src/notebook.ts', takes: ['Incoming', 'Data', 'Journal'] },
//   channel: { kind: 'hub', name: 'notes' },
//   producers: [],
//   consumer: { name: 'Incoming', file: 'src/incoming.ts' },
//   folders: [{ name: 'Data', file: 'src/data.ts' }],
//   userFiles: [{ name: 'Journal', file: 'src/journal.ts' }],
//   sharedUserFiles: [],
// }

wiring('/path/to/builder').childProcesses;
// {
//   name: 'Programs',
//   file: 'src/programs.ts',
//   programs: [
//     { from: 'package', name: '@example/python', path: 'python.exe' },
//     { from: 'folder', name: 'Builds', path: '*/engine.exe' },
//   ],
// }
```

`takes` lists what to pass to the constructor: `Mount`, or the names of the interfaces in `producers`, `consumer`, `folders`, `userFiles`, `sharedUserFiles` and `childProcesses`. `channel` is absent for an app that is on no channel: `kind` is `'group'` for a `GroupChannel` and `'hub'` for a `HubChannel`. `consumer` is absent for an app that has none, and `childProcesses` for one that may not start any program. Use `wiring` after `check`; it throws an error if the app has problems.

If there are `childProcesses`, the app may start those programs, and no app without them may start any. A root that restricts its apps:

- passes the constructor an object without members for the interface
- compares full paths, with links resolved, and ignores case on Windows. `name` is a package that the app depends on, or an interface in `folders`. `path` is relative to it. `*` stands for any characters in one part, and a `path` that is empty or ends with `/` is every program in that folder and below it
- starts watching before the app's own code runs, and refuses to run such an app where it cannot watch
- ends a program that is not in the list, also one that another program started, and logs its full path. Then it stops the app as planned, goes on ending such programs meanwhile, and starts the app again when it is next used. It allows what the operating system starts by itself
- puts off a planned stop that can wait until no program of the app is running, and shows the user which app an update waits for. It asks the user before it closes or restarts while an app is busy
- ends and logs what is left when an instance has ended, also after a crash

The root may create any number of instances of any app, also at the same time, and send a request to any of them. The exception is an app with `folders`: at most one instance for the same folder.

If there is a `channel`, the root delivers messages to the instances that are subscribed, through their `handle`. It decides when a running app is subscribed. The root:

- treats apps with the same `name` as one channel, whatever package they come from
- gives a message to every subscriber of a `'group'`, returns the first answer to the sender, and drops later ones
- lets a `'hub'` have one subscriber at a time, gives it every message, and returns its answer. It refuses a second one as long as the first is there
- refuses a subscriber of one kind as long as there is one of the other kind with the same `name`. `check` cannot see this, because it only sees one package
- lets an app that it refused answer its own pages
- makes a `Context` for each message, with the sender in `identity` and the name of the sending app's package in `senderApp`. It verifies that `identity` is the user who is signed in where the sending app runs. The root of that place fills in `senderApp`, which cannot be verified from elsewhere. For a message that no app sent, it verifies in the same way that `identity` is the user who signed in to the program that sent it, and `senderApp` is `undefined`. It never takes either from the state. `request` is a `POST` to the app's own address, without a body or anything else of the sender
- does not keep messages, and does not deliver them to an app without a `channel`

In the `Context` of an ordinary request, `senderApp` is `undefined` too. Only `consume` tells an app which of the two it got.

For each interface in `producers`, the root creates an object and passes it to the constructor. Its `produce`:

- sends the state to `channel`, without looking at it, checking it or changing it. It does not tell the app whether that is a group or a hub
- sends as the user who is signed in where the app runs. For an ordinary request, that is the user in `context`. For the `context` of a message, it is never the sender of that message, although `identity` stays that sender
- throws an error for a `context` that the root did not make itself, so an app cannot send as another user
- returns the answer, or `undefined` at once if nobody is subscribed
- throws an error if there are subscribers but none of them answers, because they stopped, cannot be reached or threw an error

For a `consumer`, the root also creates an object and passes it to the constructor. Its `consume`:

- returns the state that was sent for that `context`, text as text and bytes as bytes, also if it is empty and also if it is asked again
- returns `undefined` for the `context` of an ordinary request, and throws an error for one that the root did not make itself

For each interface in `folders`, the root creates an object with the `path` of a folder that exists, and passes it to the constructor. The root:

- uses the same folder for the same package and the same name after a restart and for the next version in the same place, and gives no other app access to it
- makes sure that at most one instance uses the same folder at a time, also while it deploys a new version and while `beforeStop` of the old instance runs. It lets requests that are being answered finish first, but not without a limit
- never reads, writes, checks, moves or backs up what is in a folder, and does not delete it when the app is updated or removed. The one exception is a file that the app itself copies with `fetch` or `save`
- decides where the folders are in the place where the app runs

For each interface in `userFiles`, the root creates an object that implements `UserFiles` and passes it to the constructor. It does not limit the number of instances. The root:

- keeps the files for the user who is signed in where the app runs, as `produce` sends as, never for the sender of a message. It gives the same package and the same name the same files in every place where that user runs it, and gives no other app or user access to them
- throws an error for a `context` that it did not make itself
- keeps and returns every file exactly as it was, of any size, and gives `read` and `fetch` the same files, whether they came from `write` or `save`
- refuses with an error, without a `reason`, text that is not a string, is not well-formed Unicode or has more than 10 000 000 bytes as UTF-8, a `read` of a file that is not UTF-8, a `maxBytes` that is not a whole number of zero or more, and a path that is not one of the contract's: parts joined by `/`, each of at most 32 characters and matching `^[a-z0-9]+(-[a-z0-9]+)*(\.[a-z0-9]+)?$`. A path can be a file and also the start of other paths
- refuses with an error, without a `reason`, a `target` or `source` that is not a full path inside a folder of the app, also if it leads outside through a link. So it refuses every one of an app without `folders`
- only gives back the app's own paths, never an identifier of its own
- makes each `write`, `save` and `fetch` whole or not there at all, leaves nothing behind after an error, and lets the last complete write of a path win, also between places. If the `source` changes during a `save`, it throws an error with `reason: 'unavailable'`
- copies at most `maxBytes` for a `fetch`, and throws an error with `reason: 'too-large'` for a larger file, and for a `read` of more than 10 000 000 bytes. It has no time limit for a copy that goes on
- makes a change visible in every place before it resolves, so that a later member anywhere sees its result or a newer one
- throws an error with `reason: 'not-allowed'` while the user has not allowed it to keep their files, or that permission has ended, with `reason: 'full'` for a `write` or `save` over a limit that it has for the user, or a `fetch` without space for the copy, and with `reason: 'unavailable'` for anything else that keeps it from reading or writing them. That can be true for one file, and `list` still has it. It tells the app nothing more, and still creates the app and answers its other members
- decides how and where it keeps the files

For each interface in `sharedUserFiles`, the root creates an object that implements `SharedUserFiles` and passes it to the constructor. An app that has one always has a `channel`. Everything above about `userFiles` is true here too, except whose files they are and which write wins. The root:

- gives the same files to every app with the same `channel.name` and the same interface name, whatever package it is of, for every user and in every place, also if the channel refused it as a subscriber. It gives them to no other app. `check` sees one package, so it cannot tell which other apps have them
- gives a file another `revision` with every `write` and `save`, one that it never had before, also after it was removed. It returns that one from them, and the current one from `read`, `fetch` and `list`
- compares the `revision` that it gets with the current one, and makes the change, as one step for all places. If they differ, if there is a file and it got none, or if there is no file and it got one, it throws an error with `reason: 'changed'` and changes nothing
- gives `list` the user who is signed in where the app ran that saved the file last in `savedBy`, which it verified, and when that was in `savedAt`. It never takes either from the app

If an instance has a `beforeStop` method, the root calls it before every planned stop of that instance: a restart, a replacement, also by a new version, and any other stop that the root chose. An app without one is stopped as before. The root:

- calls it at most once for an instance, and nothing of the instance afterwards. A forced stop or a crash may skip it
- sends no new requests or messages to the instance from the moment that it calls it, and lets the ones being handled finish, also at the same time
- passes a `StopContext` that it made itself, with the user who is signed in where the app runs in `identity`, a logger, the grace period in milliseconds in `gracePeriod`, and a `signal` that it aborts when that period is over. The grace period is bounded, and the same for every instance
- accepts that context in `UserFiles`, `SharedUserFiles`, `produce` and `consume` until `beforeStop` settles or the grace period is over, and refuses it with an error afterwards. `consume` returns `undefined` for it, and `produce` sends as that user
- may stop the instance once the grace period is over, whether or not `beforeStop` has settled, and logs a rejection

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
