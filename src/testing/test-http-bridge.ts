import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/**
 * For testing only.
 * Turns the requests of Node's HTTP server into Fetch requests, and writes the responses back.
 */
export class TestHttpBridge {
  /** The request at the root's origin, such as "http://localhost:8787". It is aborted when the client goes away. */
  request(incoming: IncomingMessage, outgoing: ServerResponse, origin: string): Request {
    const headers = new Headers();
    for (let index = 0; index < incoming.rawHeaders.length; index += 2) headers.append(incoming.rawHeaders[index], incoming.rawHeaders[index + 1]);
    const aborted = new AbortController();
    outgoing.on('close', () => outgoing.writableFinished || aborted.abort());
    const method = incoming.method ?? 'GET';
    const body = method === 'GET' || method === 'HEAD' ? undefined : (Readable.toWeb(incoming) as ReadableStream<Uint8Array>);
    return new Request(new URL(incoming.url ?? '/', origin), { method, headers, body, signal: aborted.signal, duplex: 'half' } as RequestInit);
  }

  async respond(outgoing: ServerResponse, response: Response, method: string): Promise<void> {
    const headers: Record<string, string[]> = {};
    // set-cookie comes once for each cookie.
    for (const [name, value] of response.headers) (headers[name] ??= []).push(value);
    outgoing.writeHead(response.status, response.statusText, headers);
    if (response.body === null || method === 'HEAD') {
      await response.body?.cancel();
      outgoing.end();
      return;
    }
    await pipeline(Readable.fromWeb(response.body as never), outgoing);
  }
}
