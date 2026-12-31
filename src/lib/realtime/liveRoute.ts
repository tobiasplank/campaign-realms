/**
 * The relay of a live channel (live.ts), DM roles only; every module has a
 * route of its own made from it:
 *
 * GET  ?entry=<uuid>   server-sent events `live` with the sealed packets of
 *                      that document, handed over on the hub's topic
 *                      `<topic>:<campaign>`; `replaced` ends the oldest one
 *                      of an account that opens too many, its page then waits
 *                      for its member
 * POST <LivePacket>    sends a sealed packet to the others; the server adds
 *                      `from` (the caller's user id)
 *
 * A stream ends as soon as its account is no DM role any more: the account's
 * own signals tell it, and every heartbeat asks again. While the database does
 * not answer, the role is not known: new requests get 503, open streams stay
 * for a minute.
 *
 * The packets are encrypted with a key derived from the DM key; the server
 * only checks the role, the shape, sizes and a rate limit.
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../http';
import { logApiError } from '../api/errors';
import { contentError, contentRequest, type ContentRequest } from '../campaignContent/server';
import { listen, listenLive, realtimeAvailable, sendLive } from './hub';
import { openEventStream, signInEnd, signInOf } from './eventStream';
import { isCampaignDm } from '../rbac';
import { readStreamRole } from '../campaign/currentRole';
import { LIVE_LIMITS, WindowLimiter, parseLivePacket, parseRelayedPacket } from './live';
import { UUID } from '../validate';

/** Role checks of senders, kept briefly so typing and drawing don't query the database for every packet */
const ROLE_TTL_MS = 30_000;
/** `dm` is null once it may have changed. `turn` counts questions and changes: what was asked before a change never counts after it */
const roles = new Map<string, { dm: boolean | null; at: number; turn: number }>();
let turns = 0;
const roleKey = ({ campaignId, userId }: ContentRequest) => `${campaignId}:${userId}`;

/** Throws when the database does not answer, which says nothing about the role and is never kept */
async function isDm(request: ContentRequest, fresh = false): Promise<boolean> {
  const key = roleKey(request);
  const cached = roles.get(key);
  if (!fresh && cached && cached.dm !== null && Date.now() - cached.at < ROLE_TTL_MS) return cached.dm;
  const turn = (turns += 1);
  const dm = isCampaignDm(await readStreamRole(request.campaignId, request.userId));
  if (roles.size > 5000) roles.clear();
  if (turn > (roles.get(key)?.turn ?? 0)) roles.set(key, { dm, at: Date.now(), turn });
  return dm;
}

/** A role that is not known is asked for again after this long, then after twice as long */
const ASK_AGAIN_MS = 1_500;
/** After a stream opened, for a role that was taken away while it did; the channel of the signals stands by then */
const ONCE_MORE_MS = 1_000;
/** Not known for so long: the stream ends, and the browser connects again */
const UNKNOWN_FOR_MS = 60_000;

/** Ends an open stream once its account is no DM role any more, but not for a database that is silent for a moment */
function watchRole(request: ContentRequest, end: () => void): { ask: () => void; stop: () => void } {
  /** Runs while the role is not known */
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  /** Only the answer to the newest question counts */
  let question = 0;
  const stop = () => {
    question += 1;
    clearTimeout(deadline);
    clearTimeout(retry);
    deadline = undefined;
  };
  const ask = (wait = ASK_AGAIN_MS) => {
    clearTimeout(retry);
    deadline ??= setTimeout(end, UNKNOWN_FOR_MS);
    const mine = (question += 1);
    isDm(request, true).then(
      (dm) => {
        if (mine !== question) return;
        stop();
        if (!dm) end();
      },
      () => {
        if (mine === question) retry = setTimeout(() => ask(wait * 2), wait);
      },
    );
  };
  const changed = () => {
    // What was known before says nothing about what the account sends from now on
    roles.set(roleKey(request), { dm: null, at: 0, turn: (turns += 1) });
    ask();
  };
  const stopSignals = listen(
    `user:${request.userId}`,
    (signal) => signal.table === 'campaign_members' && signal.campaign?.toLowerCase() === request.campaignId.toLowerCase() && changed(),
    // The signal may have been among those that got lost
    changed,
  );
  retry = setTimeout(ask, ONCE_MORE_MS);
  return {
    // Already being asked for: the answer or the deadline comes
    ask: () => deadline === undefined && ask(),
    stop: () => {
      stop();
      stopSignals();
    },
  };
}

/** What an account sends in a minute through all live routes together: room for forty syncs of the longest documents */
const sizeLimiter = new WindowLimiter(40 * LIVE_LIMITS.data, 60_000);

interface LiveRelay {
  /** Start of the hub's topic */
  topic: 'planning' | 'map-drawing';
  /** Answers when the document isn't there; without it any id has a channel, as nothing but packets of DM roles goes through it */
  missingIn?: (request: ContentRequest, id: string) => Promise<Response | null>;
}

export function liveRoute({ topic, missingIn }: LiveRelay): { GET: APIRoute; POST: APIRoute } {
  /** Fast typing sends eight packets per second, cursor included; this leaves room for a second window */
  const limiter = new WindowLimiter(900, 60_000);

  /** Null, and a line in the log, when the database does not answer */
  const askDm = (request: ContentRequest, fresh = false): Promise<boolean | null> =>
    isDm(request, fresh).catch((err: unknown) => {
      logApiError(`${topic}-live`, 'Reading the role failed', err);
      return null;
    });
  /** The server hears of no changed role without its service key */
  const unavailable = (locale: ContentRequest['locale']) => {
    console.error(`[${topic}-live] No service key for Realtime`);
    return contentError('liveUnavailable', 503, locale);
  };

  const GET: APIRoute = async (context) => {
    const request = await contentRequest(context);
    if (request instanceof Response) return request;
    const entry = context.url.searchParams.get('entry') ?? '';
    if (!UUID.test(entry)) return contentError('invalidRequest', 400, request.locale);
    if (!realtimeAvailable()) return unavailable(request.locale);
    const dm = await askDm(request, true);
    if (dm === null) return contentError('liveUnavailable', 503, request.locale);
    if (!dm) return contentError('forbidden', 403, request.locale);
    const wanted = entry.toLowerCase();
    const missing = await missingIn?.(request, wanted);
    if (missing) return missing;

    let askRole = () => {};
    const response = openEventStream({
      userId: request.userId,
      signedInUntil: await signInEnd(request.supabase),
      signIn: await signInOf(request.supabase),
      kind: 'live',
      signal: context.request.signal,
      retryMs: 3000,
      start: ({ send, end }) => {
        const stopPackets = listenLive(`${topic}:${request.campaignId}`, (payload) => {
          const packet = parseRelayedPacket(payload);
          if (packet && packet.entry === wanted) send('live', packet);
        });
        const role = watchRole(request, end);
        askRole = role.ask;
        // Tells the browser the relay is listening, so its first packets aren't lost
        send('ready', {});
        return () => {
          stopPackets();
          role.stop();
        };
      },
      // A signal can get lost on its way from the database; the answer ends the stream if need be
      stillAllowed: async () => {
        askRole();
        return true;
      },
    });
    return response ?? contentError('liveRateLimited', 429, request.locale);
  };

  const POST: APIRoute = async (context) => {
    const request = await contentRequest(context);
    if (request instanceof Response) return request;
    const { locale } = request;
    // The packet's own limits plus room for the JSON keys and the iv
    const body = await readJsonBody(context.request, LIVE_LIMITS.data + 1024);
    if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
    const packet = parseLivePacket(body.value);
    if (!packet) return contentError('invalidRequest', 400, locale);
    if (!realtimeAvailable()) return unavailable(locale);
    const now = Date.now();
    if (!limiter.allow(request.userId, now) || !sizeLimiter.allow(request.userId, now, packet.data.length)) return contentError('liveRateLimited', 429, locale);
    const dm = await askDm(request);
    if (dm === null) return contentError('liveUnavailable', 503, locale);
    if (!dm) return contentError('forbidden', 403, locale);
    sendLive(`${topic}:${request.campaignId}`, { ...packet, from: request.userId });
    return json({ success: true });
  };

  return { GET, POST };
}
