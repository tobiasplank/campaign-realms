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
import { json } from '../../../../lib/http';
import { contentError, contentRequest, type ContentRequest } from '../../../../lib/campaignContent/server';
import { broadcastLive, listenLive, realtimeAvailable } from '../../../../lib/realtime/hub';
import { isCampaignDm } from '../../../../lib/rbac';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { LIVE_LIMITS, WindowLimiter, parseLivePacket, parseRelayedPacket } from '../../../../lib/planning/live';

const HEARTBEAT_MS = 25_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  const teardown = () => {
    closed = true;
    stop?.();
    stop = null;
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
      context.request.signal.addEventListener('abort', () => {
        teardown();
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      });
      write('retry: 3000\n\n');
      stop = listenLive(`planning:${request.campaignId}`, (payload) => {
        const packet = parseRelayedPacket(payload);
        if (packet && packet.entry === wanted) write(`event: live\ndata: ${JSON.stringify(packet)}\n\n`);
      });
      // Tells the browser the relay is listening, so its first packets aren't lost
      write('event: ready\ndata: {}\n\n');
      heartbeat = setInterval(() => write(': keep-alive\n\n'), HEARTBEAT_MS);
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
  const length = Number(context.request.headers.get('content-length') ?? '0');
  if (length > LIVE_LIMITS.data + 1024) return contentError('bodyTooLarge', 413, locale);
  const packet = parseLivePacket(await context.request.json().catch(() => null));
  if (!packet) return contentError('invalidRequest', 400, locale);
  if (!realtimeAvailable()) return contentError('liveUnavailable', 503, locale);
  if (!limiter.allow(request.userId)) return contentError('liveRateLimited', 429, locale);
  if (!(await isDm(request))) return contentError('forbidden', 403, locale);
  const sent = await broadcastLive(`planning:${request.campaignId}`, { ...packet, from: request.userId });
  if (!sent) return contentError('liveUnavailable', 503, locale);
  return json({ success: true });
};
