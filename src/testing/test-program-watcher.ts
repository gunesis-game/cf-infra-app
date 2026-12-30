import type { ChildProcessByStdio } from 'node:child_process';
import { spawn } from 'node:child_process';
import { extname } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { createInterface } from 'node:readline';
import type { TestProgramList } from './test-program-list.ts';

/**
 * For testing only.
 * Warns about programs that run because of the apps and that none of them named. It never ends one. It can only watch on
 * Windows. The apps share one process, so it does not know which of them started a program.
 */
export class TestProgramWatcher {
  readonly #console: Console;
  readonly #platform: NodeJS.Platform;
  readonly #processId: number;
  /** What the operating system starts by itself. */
  readonly #system: TestProgramList;
  readonly #wait = 100;
  readonly #script = "Promise.all([import(process.argv[1]), import('node:ffi')]).then(([{ TestJobWatch }, ffi]) => new TestJobWatch(ffi, process.stdin, process.stdout, Number(process.argv[3])).run(Number(process.argv[2])))";
  readonly #warned = new Set<string | null>();
  #watching: ChildProcessByStdio<Writable, Readable, Readable> | undefined;
  #ended: Promise<void> | undefined;

  constructor(console: Console, platform: NodeJS.Platform, processId: number, system: TestProgramList) {
    this.#console = console;
    this.#platform = platform;
    this.#processId = processId;
    this.#system = system;
  }

  /** Resolves when it is watching, or when it has said that it cannot. */
  async start(named: TestProgramList): Promise<void> {
    if (this.#platform !== 'win32') {
      this.#cannot(`it can only do that on Windows, and not on ${this.#platform}`);
      return;
    }
    const file = new URL(`./test-job-watch${extname(import.meta.url)}`, import.meta.url).href;
    const child = spawn(process.execPath, ['--no-warnings', '-e', this.#script, file, String(this.#processId), String(this.#wait)], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.#watching = child;
    let errors = '';
    child.stderr.setEncoding('utf8').on('data', (text: string) => { errors += text; });
    child.stdin.on('error', () => undefined);
    const lines = createInterface({ input: child.stdout });
    await new Promise<void>((resolve) => {
      let failure: Error | undefined;
      child.on('error', (error) => { failure = error; });
      this.#ended = new Promise((end) => {
        child.on('close', () => {
          // It only ends by itself if something is wrong.
          if (this.#watching === child) this.#cannot(failure?.message ?? /^\w*Error.*$/m.exec(errors)?.[0] ?? 'the process that watches has ended');
          this.#watching = undefined;
          resolve();
          end();
        });
      });
      lines.on('line', (line) => {
        const { path } = JSON.parse(line) as { path?: string | null };
        if (path === undefined) resolve();
        else this.#check(path, named);
      });
    });
    // Watching is no reason to keep the process running.
    this.#hold(child, false);
  }

  /** Resolves when it has warned about everything that was started before this. */
  async stop(): Promise<void> {
    const child = this.#watching;
    this.#watching = undefined;
    if (child === undefined) return;
    this.#hold(child, true);
    child.stdin.end();
    await this.#ended;
  }

  #check(path: string | null, named: TestProgramList): void {
    // A build can start the same program thousands of times.
    if (this.#warned.has(path) || (path !== null && (named.has(path) || this.#system.has(path)))) return;
    this.#warned.add(path);
    if (path === null) this.#console.warn('[cf-infra-app test root] a program ran that had ended before its path could be read, so it may not be one that an app names');
    else this.#console.warn(`[cf-infra-app test root] ${path} was started, and no app names it in its ChildProcesses. The real root ends it, and stops the app`);
  }

  #cannot(reason: string): void {
    this.#console.warn(`[cf-infra-app test root] the test root cannot watch which programs the apps start, so it does not warn about the ones that they do not name: ${reason}`);
  }

  #hold(child: ChildProcessByStdio<Writable, Readable, Readable>, hold: boolean): void {
    for (const part of [child, child.stdin, child.stdout, child.stderr] as unknown as { ref(): void; unref(): void }[]) {
      if (hold) part.ref();
      else part.unref();
    }
  }
}
