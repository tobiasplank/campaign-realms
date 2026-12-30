/**
 * Live co-editing of planning entries (phase R), DM roles only.
 *
 * GET  ?entry=<uuid>   server-sent events `live` with the sealed packets of
 *                      that entry (src/lib/planning/live.ts), relayed on the
 *                      topic `planning:<campaign>` of the hub;
 *                      `replaced` ends the oldest one of an account that
 *                      opens too many, its page then waits for its member
 * POST <LivePacket>    sends a sealed packet to the other editors; the
 *                      server adds `from` (the caller's user id)
 *
 * The packets are encrypted with a key derived from the DM key; the server
 * only checks the role, the shape, sizes and a rate limit.
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../../../../lib/http';
import { contentError, contentRequest, type ContentRequest } from '../../../../lib/campaignContent/server';
import { listenLive, realtimeAvailable, sendLive } from '../../../../lib/realtime/hub';
import { openEventStream, signInEnd, signInOf } from '../../../../lib/realtime/eventStream';
import { isCampaignDm } from '../../../../lib/rbac';
import { readStreamRole } from '../../../../lib/campaign/currentRole';
import { logApiError } from '../../../../lib/api/errors';
import { LIVE_LIMITS, WindowLimiter, parseLivePacket, parseRelayedPacket } from '../../../../lib/planning/live';
import { UUID } from '../../../../lib/validate';

/** Fast typing sends eight packets per second, cursor included; this leaves room for a second window */
const limiter = new WindowLimiter(900, 60_000);
/** What an account sends in a minute: room for forty syncs of the longest entries */
const sizeLimiter = new WindowLimiter(40 * LIVE_LIMITS.data, 60_000);

/** Role checks of senders, kept briefly so typing doesn't query the database for every packet */
const ROLE_TTL_MS = 30_000;
const roles = new Map<string, { dm: boolean; at: number }>();

/** Null, and a line in the log, when the database does not answer */
async function askDm(request: ContentRequest, fresh = false): Promise<boolean | null> {
  try {
    return await isDm(request, fresh);
  } catch (err) {
    logApiError('planning-live', 'Reading the role failed', err);
    return null;
  }
}

/** The server can't relay anything without its service key */
function unavailable(locale: ContentRequest['locale']): Response {
  console.error('[planning-live] No service key for Realtime');
  return contentError('liveUnavailable', 503, locale);
}

/** Throws when the database does not answer */
async function isDm({ campaignId, userId }: ContentRequest, fresh = false): Promise<boolean> {
  const key = `${campaignId}:${userId}`;
  const cached = roles.get(key);
  if (!fresh && cached && Date.now() - cached.at < ROLE_TTL_MS) return cached.dm;
  const dm = isCampaignDm(await readStreamRole(campaignId, userId));
  if (roles.size > 5000) roles.clear();
  roles.set(key, { dm, at: Date.now() });
  return dm;
}

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const entry = context.url.searchParams.get('entry') ?? '';
  if (!UUID.test(entry)) return contentError('invalidRequest', 400, request.locale);
  if (!realtimeAvailable()) return unavailable(request.locale);
  const dm = await askDm(request, true);
  if (dm === null) return contentError('liveUnavailable', 503, request.locale);
  if (!dm) return contentError('forbidden', 403, request.locale);
  const wanted = entry.toLowerCase();

  const response = openEventStream({
    userId: request.userId,
    signedInUntil: await signInEnd(request.supabase),
    signIn: await signInOf(request.supabase),
    kind: 'live',
    signal: context.request.signal,
    retryMs: 3000,
    start: ({ send }) => {
      const stop = listenLive(`planning:${request.campaignId}`, (payload) => {
        const packet = parseRelayedPacket(payload);
        if (packet && packet.entry === wanted) send('live', packet);
      });
      // Tells the browser the relay is listening, so its first packets aren't lost
      send('ready', {});
      return stop;
    },
    // A demoted member stops receiving packets
    stillAllowed: () => isDm(request, true),
  });
  return response ?? contentError('liveRateLimited', 429, request.locale);
};

export const POST: APIRoute = async (context) => {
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
  sendLive(`planning:${request.campaignId}`, { ...packet, from: request.userId });
  return json({ success: true });
};
