/**
 * Streams of server-sent events with readers who don't keep up. The server's
 * writer is Astro's own code as the build changes it (scripts/stream-pressure.mjs),
 * over a real connection of this machine.
 */
import { readFileSync } from 'node:fs';
import { createServer, get, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withPressure } from '../../../../scripts/stream-pressure.mjs';
import { STREAM_LIMITS, openEventStream, type EventStream } from '../eventStream';
import { closeStreamsOf, countStreams } from '../openStreams';

const USER = 'reader';
const source = withPressure(readFileSync(join(dirname(createRequire(import.meta.url).resolve('astro/package.json')), 'dist/core/app/node.js'), 'utf8'));

/** `writeResponse` of the changed file alone; its imports are not needed for a stream */
const writeResponse: (source: Response, destination: ServerResponse) => Promise<void> = new Function(
  'Http2ServerResponse',
  'createOutgoingHttpHeaders',
  'getAbortControllerCleanup',
  `${source.slice(source.indexOf('export async function writeResponse'), source.indexOf('/**', source.indexOf('export async function writeResponse'))).replace('export ', '')}; return writeResponse;`,
)(class {}, (headers: Headers) => Object.fromEntries(headers), () => undefined);

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((clean) => clean());
  closeStreamsOf(USER);
  vi.restoreAllMocks();
});

const request = (kind: 'signals' | 'live' = 'live', signal = new AbortController().signal) => {
  let stream: EventStream | null = null;
  const stop = vi.fn();
  const response = openEventStream({
    userId: USER,
    kind,
    signal,
    retryMs: 3000,
    start: (opened) => {
      stream = opened;
      return stop;
    },
  });
  return { response, stop, stream: () => stream! };
};

/** Serves one stream and connects a reader to it */
async function connect() {
  const opened = request();
  let connection: ServerResponse | null = null;
  const server = createServer((_, res) => {
    connection = res;
    void writeResponse(opened.response!, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const incoming = await new Promise<IncomingMessage>((resolve) => get({ port: (server.address() as AddressInfo).port, host: '127.0.0.1', agent: false }, resolve));
  incoming.on('error', () => undefined);
  cleanups.push(() => {
    incoming.destroy();
    server.closeAllConnections();
    server.close();
  });
  return { ...opened, incoming, connection: () => connection! };
}

const PACKET = 'x'.repeat(600_000);
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('event streams', () => {
  it('drops the connection of a reader who stopped reading, and what waited for it', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { stream, stop, incoming, connection } = await connect();
    incoming.pause();
    let most = 0;
    for (let sent = 0; sent < 200 && !connection().destroyed; sent++) {
      stream().send('live', PACKET);
      await pause();
      most = Math.max(most, connection().writableLength);
    }
    expect(connection().destroyed).toBe(true);
    expect(stop).toHaveBeenCalledOnce();
    expect(countStreams(USER, 'live')).toBe(0);
    // The connection itself never holds more than the packet it was given last
    expect(most).toBeLessThan(2 * PACKET.length);
    await pause();
    expect(logged).not.toHaveBeenCalled();
  });

  it('delivers everything to a reader who keeps up', async () => {
    const { stream, stop, incoming } = await connect();
    let received = 0;
    incoming.on('data', (chunk: Buffer) => (received += chunk.length));
    for (let sent = 0; sent < 40; sent++) {
      stream().send('live', PACKET);
      await vi.waitFor(() => expect(received).toBeGreaterThan((sent + 1) * PACKET.length));
    }
    expect(stop).not.toHaveBeenCalled();
    const ended = new Promise((resolve) => incoming.on('end', resolve));
    stream().end();
    await ended;
    expect(stop).toHaveBeenCalledOnce();
  });

  it('ends a stream nobody reads at once when the account is shut out', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { stream, incoming, connection } = await connect();
    incoming.pause();
    // Fill the connection until something waits, but less than the limit
    while (!connection().writableNeedDrain) {
      stream().send('live', PACKET);
      await pause();
    }
    stream().send('live', PACKET);
    expect(closeStreamsOf(USER)).toBe(1);
    await vi.waitFor(() => expect(connection().destroyed).toBe(true));
  });

  it('opens only so many streams of a kind for an account', () => {
    const first = request();
    for (let open = 1; open < STREAM_LIMITS.live.streams; open++) expect(request().response).not.toBeNull();
    expect(request().response).toBeNull();
    expect(request('signals').response).not.toBeNull();
    first.stream().end();
    expect(request().response).not.toBeNull();
  });

  it('ends with its request, also one that was gone before', () => {
    const gone = new AbortController();
    const { stop } = request('live', gone.signal);
    gone.abort();
    expect(stop).toHaveBeenCalledOnce();
    expect(request('live', gone.signal).stop).toHaveBeenCalledOnce();
    expect(countStreams(USER, 'live')).toBe(0);
  });

  it('starts with the time to wait and ends when the reader may no longer listen', async () => {
    vi.useFakeTimers();
    try {
      const response = openEventStream({ userId: USER, kind: 'live', signal: new AbortController().signal, retryMs: 3000, start: ({ send }) => (send('ready', {}), () => undefined), stillAllowed: async () => false });
      await vi.advanceTimersByTimeAsync(0);
      const reader = response!.body!.getReader();
      const text = async () => new TextDecoder().decode((await reader.read()).value);
      expect(await text()).toBe('retry: 3000\n\n');
      expect(await text()).toBe('event: ready\ndata: {}\n\n');
      await vi.advanceTimersByTimeAsync(25_000);
      expect((await reader.read()).done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the wait in Astro\'s writer', () => {
  it('refuses code that no longer looks as expected', () => {
    expect(() => withPressure(source.replace('const reader = body.getReader();', ''))).toThrow('writeResponse changed');
    expect(() => withPressure('')).toThrow('writeResponse changed');
  });
});
