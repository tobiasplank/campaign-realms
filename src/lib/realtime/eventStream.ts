/**
 * The one way the server opens a stream of server-sent events ([ARCH-5],
 * [SEC-15]). It ends with the request, with a ban, when its account signs out
 * or the sign-in it was opened with runs out, and when the reader falls too far behind: what waits for a reader is bounded for each stream, and so
 * is the number of streams of an account. The browser then connects again and
 * asks for what it missed, as after any broken connection.
 *
 * What waits is only known when the server stops taking chunks for a
 * connection that is full; scripts/stream-pressure.mjs sees to that.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { isObject } from '../validate';
import { closeOldestStream, countStreams, signInMark, trackStream, type StreamKind } from './openStreams';

const HEARTBEAT_MS = 25_000;
/** An event, no comment: only that way the page notices when a connection died without a word (client.ts) */
const BEAT = 'event: beat\ndata: {}\n\n';
/** How long the last words of a stream may take to reach its reader */
const GOODBYE_MS = 5_000;

/**
 * `waiting`: bytes that may wait for the reader. `streams`: open streams of
 * one account, enough for many tabs on several devices. `full`: what happens
 * to one more. Pages that know the event `replaced` don't come back by
 * themselves, so the oldest stream, often one nobody reads any more, makes room.
 */
export const STREAM_LIMITS: Record<StreamKind, { waiting: number; streams: number; full: 'refuse' | 'replace' }> = {
  // The page asks again later (client.ts)
  signals: { waiting: 64 * 1024, streams: 100, full: 'refuse' },
  // Four of the largest packets (LIVE_LIMITS)
  live: { waiting: 2_500_000, streams: 16, full: 'replace' },
};

export interface EventStream {
  send: (event: string, data: unknown) => void;
  /** Ends the stream; what still waits for the reader is dropped */
  end: () => void;
}

interface Options {
  userId: string;
  /** When the sign-in the stream was opened with runs out (`signInEnd`). The browser then connects again, and that request renews the sign-in or is refused */
  signedInUntil: number;
  /** The mark of that sign-in (`signInOf`), so signing out finds the stream also while nobody can say whose it is */
  signIn: string | null;
  kind: StreamKind;
  /** Whoever has a stream of a campaign open is online there (`lastOn`) */
  campaignId?: string | null;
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

/** When the sign-in of this request runs out, in milliseconds; 0 when unknown, so the stream ends early. Only for a request whose user was just read: the sign-in service checked the token then. The date beside it in the cookie is nobody's word */
export async function signInEnd(supabase: Pick<SupabaseClient, 'auth'>): Promise<number> {
  const { data } = await supabase.auth.getSession();
  try {
    const claims: unknown = JSON.parse(Buffer.from(data.session?.access_token.split('.')[1] ?? '', 'base64url').toString());
    return isObject(claims) && typeof claims.exp === 'number' ? claims.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

/** The mark of this request's sign-in (openStreams.ts); under the same condition as `signInEnd` */
export async function signInOf(supabase: Pick<SupabaseClient, 'auth'>): Promise<string | null> {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  return token ? signInMark(token) : null;
}

/** Null when the account has too many streams of this kind open and none makes room */
export function openEventStream({ userId, signedInUntil, signIn, kind, campaignId, signal, retryMs, start, stillAllowed }: Options): Response | null {
  const limits = STREAM_LIMITS[kind];
  if (countStreams(userId, kind) >= limits.streams) {
    if (limits.full === 'refuse') return null;
    closeOldestStream(userId, kind);
  }

  const encoder = new TextEncoder();
  let teardown = () => {};

  const body = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        let closed = false;
        let stop: (() => void) | null = null;
        const room = () => controller.desiredSize ?? 0;

        const end = (reason?: 'replaced') => {
          if (closed) return;
          teardown();
          // Closing would keep everything that waits until somebody reads it
          if (room() < limits.waiting) return controller.error(behind());
          controller.enqueue(encoder.encode(reason ? `event: ${reason}\ndata: {}\n\n` : ': end\n\n'));
          controller.close();
          // Does nothing to a stream that was read to its end; otherwise the reader is gone, and its connection goes too
          setTimeout(() => controller.error(behind()), GOODBYE_MS).unref();
        };
        const onAbort = () => end();
        const write = (text: string) => {
          if (closed) return;
          const chunk = encoder.encode(text);
          if (chunk.byteLength > room()) {
            teardown();
            controller.error(behind());
          } else controller.enqueue(chunk);
        };

        const forget = trackStream(userId, end, kind, { campaignId, signIn });
        const heartbeat = setInterval(() => {
          // Never renewed from here: the new sign-in could not reach the browser
          if (Date.now() >= signedInUntil) return end();
          if (!stillAllowed) return write(BEAT);
          void stillAllowed().then(
            (allowed) => (allowed ? write(BEAT) : end()),
            // Not known this time; the next heartbeat asks again
            () => write(BEAT),
          );
        }, HEARTBEAT_MS);
        teardown = () => {
          if (closed) return;
          closed = true;
          forget();
          clearInterval(heartbeat);
          signal.removeEventListener('abort', onAbort);
          stop?.();
        };
        signal.addEventListener('abort', onAbort, { once: true });

        write(`retry: ${retryMs}\n\n${BEAT}`);
        stop = start({ send: (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`), end: onAbort });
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
