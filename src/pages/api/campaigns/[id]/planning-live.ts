/**
 * Live co-editing of planning entries (phase R), DM roles only.
 *
 * GET  ?entry=<uuid>   server-sent events `live` with the sealed packets of
 *                      that entry (src/lib/planning/live.ts), relayed from
 *                      the private Realtime topic `planning:<campaign>`
 * POST <LivePacket>    sends a sealed packet to the other editors; the
 *                      server adds `from` (the caller's user id)
 *
 * The packets are encrypted with a key derived from the DM key; the server
 * only checks the role, the shape, sizes and a rate limit.
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../../../../lib/http';
import { contentError, contentRequest, type ContentRequest } from '../../../../lib/campaignContent/server';
import { broadcastLive, listenLive, realtimeAvailable } from '../../../../lib/realtime/hub';
import { trackStream } from '../../../../lib/realtime/openStreams';
import { isCampaignDm } from '../../../../lib/rbac';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { LIVE_LIMITS, WindowLimiter, parseLivePacket, parseRelayedPacket } from '../../../../lib/planning/live';
import { UUID } from '../../../../lib/validate';

const HEARTBEAT_MS = 25_000;
/** Typing sends a few packets per second; this leaves room for bursts */
const limiter = new WindowLimiter(400, 60_000);

/** Role checks of senders, kept briefly so typing doesn't query the database for every packet */
const ROLE_TTL_MS = 30_000;
const roles = new Map<string, { dm: boolean; at: number }>();

async function isDm(request: ContentRequest, fresh = false): Promise<boolean> {
  const key = `${request.campaignId}:${request.userId}`;
  const cached = roles.get(key);
  if (!fresh && cached && Date.now() - cached.at < ROLE_TTL_MS) return cached.dm;
  const { data } = await request.supabase.from('campaign_members').select('role').eq('campaign_id', request.campaignId).eq('user_id', request.userId).maybeSingle();
  const dm = isCampaignDm(toCampaignRole(data?.role));
  if (roles.size > 5000) roles.clear();
  roles.set(key, { dm, at: Date.now() });
  return dm;
}

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const entry = context.url.searchParams.get('entry') ?? '';
  if (!UUID.test(entry)) return contentError('invalidRequest', 400, request.locale);
  if (!realtimeAvailable()) return contentError('liveUnavailable', 503, request.locale);
  if (!(await isDm(request, true))) return contentError('forbidden', 403, request.locale);
  const wanted = entry.toLowerCase();

  const encoder = new TextEncoder();
  let closed = false;
  let stop: (() => void) | null = null;
  let forget: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  const teardown = () => {
    closed = true;
    stop?.();
    forget?.();
    stop = forget = null;
    if (heartbeat) clearInterval(heartbeat);
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          teardown();
        }
      };
      const end = () => {
        teardown();
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      };
      context.request.signal.addEventListener('abort', end);
      forget = trackStream(request.userId, end);
      write('retry: 3000\n\n');
      stop = listenLive(`planning:${request.campaignId}`, (payload) => {
        const packet = parseRelayedPacket(payload);
        if (packet && packet.entry === wanted) write(`event: live\ndata: ${JSON.stringify(packet)}\n\n`);
      });
      // Tells the browser the relay is listening, so its first packets aren't lost
      write('event: ready\ndata: {}\n\n');
      // Each heartbeat checks the role again: a demoted member stops receiving packets.
      heartbeat = setInterval(() => {
        void isDm(request, true).then((dm) => {
          if (dm) {
            write(': keep-alive\n\n');
            return;
          }
          end();
        });
      }, HEARTBEAT_MS);
    },
    cancel() {
      teardown();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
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
  if (!realtimeAvailable()) return contentError('liveUnavailable', 503, locale);
  if (!limiter.allow(request.userId)) return contentError('liveRateLimited', 429, locale);
  if (!(await isDm(request))) return contentError('forbidden', 403, locale);
  const sent = await broadcastLive(`planning:${request.campaignId}`, { ...packet, from: request.userId });
  if (!sent) return contentError('liveUnavailable', 503, locale);
  return json({ success: true });
};
