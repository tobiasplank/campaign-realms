/**
 * The one way the server opens a stream of server-sent events ([ARCH-5],
 * [SEC-15]). It ends with the request, with a ban, and when the reader falls
 * too far behind: what waits for a reader is bounded for each stream, and so
 * is the number of streams of an account. The browser then connects again and
 * asks for what it missed, as after any broken connection.
 *
 * What waits is only known when the server stops taking chunks for a
 * connection that is full; scripts/stream-pressure.mjs sees to that.
 */
import { countStreams, trackStream, type StreamKind } from './openStreams';

const HEARTBEAT_MS = 25_000;

/**
 * `waiting`: bytes that may wait for the reader. `streams`: open streams of
 * one account, enough for many tabs on several devices.
 */
export const STREAM_LIMITS: Record<StreamKind, { waiting: number; streams: number }> = {
  signals: { waiting: 64 * 1024, streams: 100 },
  // Four of the largest packets (LIVE_LIMITS)
  live: { waiting: 2_500_000, streams: 16 },
};

export interface EventStream {
  send: (event: string, data: unknown) => void;
  /** Ends the stream; what still waits for the reader is dropped */
  end: () => void;
}

interface Options {
  userId: string;
  kind: StreamKind;
  /** The request's signal: the stream ends with its connection */
  signal: AbortSignal;
  /** How long the browser waits before it connects again */
  retryMs: number;
  /** Starts sending; returns what stops the sources */
  start: (stream: EventStream) => () => void;
  /** Asked at every heartbeat; false ends the stream */
  stillAllowed?: () => Promise<boolean>;
}

/** The reader is gone or too slow. Astro logs stream errors with the address unless they are marked as known */
const behind = () => Object.assign(new Error('The reader fell behind.'), { [Symbol.for('astro.streamErrorLogged')]: true });

/** Null when the account has too many streams of this kind open */
export function openEventStream({ userId, kind, signal, retryMs, start, stillAllowed }: Options): Response | null {
  const limits = STREAM_LIMITS[kind];
  if (countStreams(userId, kind) >= limits.streams) return null;

  const encoder = new TextEncoder();
  let teardown = () => {};

  const body = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        let closed = false;
        let stop: (() => void) | null = null;
        const room = () => controller.desiredSize ?? 0;

        const end = () => {
          if (closed) return;
          teardown();
          // Closing would keep everything that waits until somebody reads it
          if (room() < limits.waiting) controller.error(behind());
          else controller.close();
        };
        const write = (text: string) => {
          if (closed) return;
          const chunk = encoder.encode(text);
          if (chunk.byteLength > room()) {
            teardown();
            controller.error(behind());
          } else controller.enqueue(chunk);
        };

        const forget = trackStream(userId, end, kind);
        const heartbeat = setInterval(() => {
          if (!stillAllowed) return write(': keep-alive\n\n');
          void stillAllowed().then(
            (allowed) => (allowed ? write(': keep-alive\n\n') : end()),
            // Not known this time; the next heartbeat asks again
            () => undefined,
          );
        }, HEARTBEAT_MS);
        teardown = () => {
          if (closed) return;
          closed = true;
          forget();
          clearInterval(heartbeat);
          signal.removeEventListener('abort', end);
          stop?.();
        };
        signal.addEventListener('abort', end, { once: true });

        write(`retry: ${retryMs}\n\n`);
        stop = start({ send: (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`), end });
        // Ended while it started: the sources were not known yet
        if (closed) stop();
        else if (signal.aborted) end();
      },
      cancel() {
        teardown();
      },
    },
    new ByteLengthQueuingStrategy({ highWaterMark: limits.waiting }),
  );

  return new Response(body, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
