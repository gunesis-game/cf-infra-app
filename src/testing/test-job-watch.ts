import type * as Ffi from 'node:ffi';

/**
 * For testing only.
 * Reports every program that a process starts on Windows, and every program that those start. It holds the process in a
 * job object, which it never uses to limit or end anything. It runs in a process of its own, because a wrong call to
 * Windows ends the process that makes it. It writes one line of JSON for each report: `{}` when it is watching, and
 * then the `path` of each program, or `null` if that had ended before its path could be read.
 */
export class TestJobWatch {
  readonly #ffi: typeof Ffi;
  readonly #input: NodeJS.ReadStream;
  readonly #output: NodeJS.WriteStream;
  /** How many milliseconds it waits for a report before it looks whether it has to stop. */
  readonly #wait: number;
  readonly #newProcessMessage = 6;
  readonly #completionPortInformation = 7;
  readonly #assignRights = 0x0101;
  readonly #queryRights = 0x1000;
  readonly #invalidHandle = 0xffffffffffffffffn;

  constructor(ffi: typeof Ffi, input: NodeJS.ReadStream, output: NodeJS.WriteStream, wait: number) {
    this.#ffi = ffi;
    this.#input = input;
    this.#output = output;
    this.#wait = wait;
  }

  /** Watches the process with this ID until the input ends, and then reports what was started before that. */
  async run(processId: number): Promise<void> {
    let ended = false;
    this.#input.on('end', () => { ended = true; }).on('error', () => { ended = true; }).resume();
    const windows = this.#windows();
    const port = this.#watch(windows, processId);
    this.#report({});
    const message = Buffer.alloc(4);
    const key = Buffer.alloc(8);
    const id = Buffer.alloc(8);
    while (true) {
      const last = ended;
      while (windows.GetQueuedCompletionStatus(port, message, key, id, last ? 0 : this.#wait) !== 0) {
        const started = Number(id.readBigUInt64LE());
        // The first report is about the process itself.
        if (message.readUInt32LE() === this.#newProcessMessage && started !== processId) this.#report({ path: this.#path(windows, started) });
      }
      if (last) return;
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  #windows(): Record<string, (...values: unknown[]) => any> {
    return this.#ffi.dlopen('kernel32.dll', {
      CreateJobObjectW: { return: 'pointer', arguments: ['pointer', 'pointer'] },
      CreateIoCompletionPort: { return: 'pointer', arguments: ['pointer', 'pointer', 'uint64', 'uint32'] },
      SetInformationJobObject: { return: 'int32', arguments: ['pointer', 'int32', 'pointer', 'uint32'] },
      OpenProcess: { return: 'pointer', arguments: ['uint32', 'int32', 'uint32'] },
      AssignProcessToJobObject: { return: 'int32', arguments: ['pointer', 'pointer'] },
      GetQueuedCompletionStatus: { return: 'int32', arguments: ['pointer', 'pointer', 'pointer', 'pointer', 'uint32'] },
      QueryFullProcessImageNameW: { return: 'int32', arguments: ['pointer', 'uint32', 'pointer', 'pointer'] },
      CloseHandle: { return: 'int32', arguments: ['pointer'] },
    }).functions as Record<string, (...values: unknown[]) => any>;
  }

  /** Returns the completion port that gets the reports. */
  #watch(windows: Record<string, (...values: unknown[]) => any>, processId: number): bigint {
    const job = this.#succeeded('CreateJobObject', windows.CreateJobObjectW(null, null));
    const port = this.#succeeded('CreateIoCompletionPort', windows.CreateIoCompletionPort(this.#invalidHandle, null, 0, 1));
    // The key of the reports, which nothing needs, and the port.
    const information = Buffer.alloc(16);
    information.writeBigUInt64LE(port, 8);
    this.#succeeded('SetInformationJobObject', windows.SetInformationJobObject(job, this.#completionPortInformation, information, information.length));
    const watched = this.#succeeded('OpenProcess', windows.OpenProcess(this.#assignRights, 0, processId));
    this.#succeeded('AssignProcessToJobObject', windows.AssignProcessToJobObject(job, watched));
    windows.CloseHandle(watched);
    return port;
  }

  #succeeded<Result extends number | bigint>(name: string, result: Result): Result {
    if (Number(result) === 0) throw new Error(`Windows refused ${name}`);
    return result;
  }

  #path(windows: Record<string, (...values: unknown[]) => any>, processId: number): string | null {
    const opened = windows.OpenProcess(this.#queryRights, 0, processId);
    if (opened === 0n) return null;
    const text = Buffer.alloc(65_536);
    const length = Buffer.alloc(4);
    length.writeUInt32LE(text.length / 2);
    const found = windows.QueryFullProcessImageNameW(opened, 0, text, length);
    windows.CloseHandle(opened);
    return found === 0 ? null : text.toString('utf16le', 0, length.readUInt32LE() * 2);
  }

  #report(report: object): void {
    this.#output.write(`${JSON.stringify(report)}\n`);
  }
}
