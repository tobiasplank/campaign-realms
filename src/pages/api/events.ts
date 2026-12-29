/**
 * GET /api/events: SSE relay of Realtime change signals for one campaign or
 * the user ([ARCH-5]); cookie auth and a membership check, signals only, never
 * row data.
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../lib/supabase';
import { holdTopics, listen, realtimeAvailable } from '../../lib/realtime/hub';
import { openEventStream, signInEnd } from '../../lib/realtime/eventStream';
import { NO_MEMBER_HEADER } from '../../lib/realtime/access';
import { readCampaignRole, readStreamRole } from '../../lib/campaign/currentRole';
import { errorCode } from '../../lib/api/errors';
import { isUuid } from '../../lib/validate';
import { isUnclear } from '../../lib/auth/sessionEnd';
import { ownBuild } from '../../lib/realtime/signal';
import { serverVersions } from '../../lib/versions/current';
import type { CampaignRole } from '../../types/database.types';

/** How often an open stream reads the role without being told of a change */
const ROLE_CHECK_MS = 5 * 60_000;
/** Pages that lost their stream or signals together come back spread over this time */
const SPREAD_MS = 4_000;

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
 *   role     { role }      the reader's role in the campaign, first and after
 *                          every change (realtime/access.ts)
 *   revoked  { campaign }  membership ended; the campaign stream stops
 *   resync   {}            signals were lost between database and server:
 *                          everything loads again, as after a gap of the stream
 *   beat     {}            first and every 25 seconds: the stream is alive
 *   client   { version, minClient }  first event of every stream: which pages
 *                          may still write (plan 01, section 6)
 *   build    { id }        second event: the server's build, so open pages
 *                          notice a deploy (S0b)
 */
export const GET: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
    error: signInError,
  } = await supabase.auth.getUser();
  // No answer is no sign-out; the page asks again later (client.ts)
  if (!user) return new Response(null, { status: signInError && isUnclear(signInError) ? 503 : 401 });
  if (!realtimeAvailable()) return new Response(null, { status: 503 });

  const campaignParam = context.url.searchParams.get('campaign');
  if (campaignParam !== null && !isUuid(campaignParam)) return new Response(null, { status: 400 });

  let role: CampaignRole | null = null;
  if (campaignParam) {
    // RLS only returns campaigns the user owns or is a member of (or may read as a platform admin)
    const { data, error } = await supabase.from('campaigns').select('id').eq('id', campaignParam).maybeSingle();
    // No answer says nothing about the membership; the page asks again later (client.ts)
    if (error) return new Response(null, { status: 503 });
    if (!data) return new Response(null, { status: 403, headers: { [NO_MEMBER_HEADER]: '1' } });
    try {
      role = await readCampaignRole(supabase, campaignParam, user.id);
    } catch (err) {
      console.error('[events] Reading the role failed:', errorCode(err));
      return new Response(null, { status: 503 });
    }
  }

  /** When the role was read last. The first time comes early, for what changed while the stream started, and by chance, so pages that all came back after a deploy don't ask together */
  let readAt = Date.now() - Math.random() * ROLE_CHECK_MS;
  let checkRole = async (): Promise<void> => {};

  const signedInUntil = await signInEnd(supabase);
  const userTopic = `user:${user.id}`;
  const campaignTopic = campaignParam ? `campaign:${campaignParam}` : null;
  // The page loads what it missed when the stream opens: from then on nothing may get lost
  const letGo = await holdTopics(campaignTopic ? [userTopic, campaignTopic] : [userTopic]);
  const response = openEventStream({
    userId: user.id,
    signedInUntil,
    kind: 'signals',
    campaignId: role ? campaignParam : null,
    signal: context.request.signal,
    retryMs: 3000 + Math.round(Math.random() * SPREAD_MS),
    start: ({ send, end }) => {
      // An event of its own: pages from before it read `build` strictly
      send('client', serverVersions());
      send('build', { id: ownBuild() });
      if (role) send('role', { role });

      // Both topics lose their signals together: one word is enough
      let resyncing: ReturnType<typeof setTimeout> | null = null;
      const resync = () => {
        resyncing ??= setTimeout(() => {
          resyncing = null;
          send('resync', {});
        }, Math.random() * SPREAD_MS);
      };
      let stopCampaign: (() => void) | null = null;
      checkRole = async () => {
        // Platform admins have no role, and there is nothing to take from them
        if (!campaignParam || !stopCampaign || !role) return;
        const now = await readStreamRole(campaignParam, user.id);
        readAt = Date.now();
        if (now === role || !stopCampaign) return;
        role = now;
        if (now) return send('role', { role: now });
        // Leaving or being removed from the watched campaign ends its stream
        stopCampaign();
        stopCampaign = null;
        send('revoked', { campaign: campaignParam });
      };
      const stopUser = listen(userTopic, (signal) => {
        send('change', signal);
        if (signal.table !== 'campaign_members' || signal.campaign !== campaignParam) return;
        // Not known: the browser connects again and is told then
        checkRole().catch(end);
      }, resync);
      if (campaignTopic) stopCampaign = listen(campaignTopic, (signal) => send('change', signal), resync);
      return () => {
        if (resyncing !== null) clearTimeout(resyncing);
        stopUser();
        stopCampaign?.();
        stopCampaign = null;
      };
    },
    // A signal can get lost on its way from the database
    stillAllowed: async () => {
      if (Date.now() - readAt >= ROLE_CHECK_MS) await checkRole();
      return true;
    },
  });
  letGo();
  // The page asks again later (client.ts)
  return response ?? new Response(null, { status: 429 });
};
