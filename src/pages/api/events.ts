/**
 * GET /api/events: SSE relay of Realtime change signals for one campaign or
 * the user ([ARCH-5]); cookie auth and a membership check, signals only, never
 * row data.
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../lib/supabase';
import { listen, realtimeAvailable } from '../../lib/realtime/hub';
import { openEventStream } from '../../lib/realtime/eventStream';
import { isUuid } from '../../lib/validate';
import { ownBuild } from '../../lib/realtime/signal';
import { serverVersions } from '../../lib/versions/current';

/**
 * Server-sent events with change signals (phase F3).
 *
 * GET /api/events            signals for the signed-in user (own characters,
 *                            memberships)
 * GET /api/events?campaign=  additionally the campaign's signals, after the
 *                            membership check through RLS
 *
 * The browser never holds a Realtime token: the auth cookie stays httpOnly
 * and the server relays from the private topics. Events:
 *   change   { table, op, campaign }
 *   revoked  { campaign }  membership ended; the campaign stream stops
 *   client   { version, minClient }  first event of every stream: which pages
 *                          may still write (plan 01, section 6)
 *   build    { id }        second event: the server's build, so open pages
 *                          notice a deploy (S0b)
 */
export const GET: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new Response(null, { status: 401 });
  if (!realtimeAvailable()) return new Response(null, { status: 503 });

  const campaignParam = context.url.searchParams.get('campaign');
  if (campaignParam !== null && !isUuid(campaignParam)) return new Response(null, { status: 400 });

  // RLS only returns campaigns the user owns or is a member of.
  const canRead = async (campaignId: string) => {
    const { data } = await supabase.from('campaigns').select('id').eq('id', campaignId).maybeSingle();
    return data !== null;
  };
  if (campaignParam && !(await canRead(campaignParam))) return new Response(null, { status: 403 });

  const response = openEventStream({
    userId: user.id,
    kind: 'signals',
    signal: context.request.signal,
    retryMs: 5000,
    start: ({ send }) => {
      // An event of its own: pages from before it read `build` strictly
      send('client', serverVersions());
      send('build', { id: ownBuild() });

      let stopCampaign: (() => void) | null = null;
      const stopUser = listen(`user:${user.id}`, (signal) => {
        send('change', signal);
        // Leaving or being removed from the watched campaign ends its stream.
        if (campaignParam && stopCampaign && signal.table === 'campaign_members' && signal.op === 'DELETE' && signal.campaign === campaignParam) {
          void canRead(campaignParam).then((stillMember) => {
            if (stillMember || !stopCampaign) return;
            stopCampaign();
            stopCampaign = null;
            send('revoked', { campaign: campaignParam });
          });
        }
      });
      if (campaignParam) stopCampaign = listen(`campaign:${campaignParam}`, (signal) => send('change', signal));
      return () => {
        stopUser();
        stopCampaign?.();
        stopCampaign = null;
      };
    },
  });
  // The page asks again later (client.ts)
  return response ?? new Response(null, { status: 429 });
};
