/**
 * /api/campaigns/<id>/crowns: the two crowns of a campaign (plan
 * documentation/20261221_plan_next_stage/03_roles.md, sections 3 and 4).
 *
 * GET               who carries them, for DMs also a running request and how
 *                   long the owner has been away
 * POST `{ action }` 'deputy' with `userId` (owner: gives the silver crown,
 *                   null takes it back), 'request' (a DM asks for the gold
 *                   crown, the owner gets a mail), 'end' (the requester
 *                   withdraws, the owner refuses)
 *
 * The database functions check every right and deadline. A request counts
 * only once its mail is accepted: the service role reads the owner's address
 * and starts the request, both after the database agreed to it ([SEC-4]).
 */
import type { APIContext, APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { isUuid } from '../../../../lib/validate';
import { apiError, dbErrorResponse, logApiError, type DbError } from '../../../../lib/api/errors';
import { contentRequest, type ContentRequest } from '../../../../lib/campaignContent/server';
import { crownsWire } from '../../../../lib/campaign/crowns';
import { campaignPath } from '../../../../lib/campaign/invites';
import { parseWire } from '../../../../lib/api/wire';
import { limitErrorResponse } from '../../../../lib/storage/media';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { mailLook } from '../../../../lib/mail/colors';
import { crownRequestMail, mailLocale } from '../../../../lib/mail/crownRequest';
import { sendMail } from '../../../../lib/mail/send';
import type { Locale } from '../../../../i18n';

const DETAILS: Record<string, [key: string, status: number]> = {
  forbidden: ['forbidden', 403],
  invalid_target: ['invalidTarget', 400],
  not_absent: ['notAbsent', 409],
  running: ['running', 409],
  no_request: ['noRequest', 409],
  owned_campaigns: ['ownedCampaigns', 413],
};

function crownError(error: DbError, locale: Locale): Response {
  const known = error.details ? DETAILS[error.details] : undefined;
  if (known) return apiError(locale, `crowns.errors.${known[0]}`, known[1]);
  if (error.code === 'PT429') return apiError(locale, 'crowns.errors.tooSoon', 429);
  return limitErrorResponse(error, locale) ?? dbErrorResponse(error, locale, 'crowns', 'crowns.errors.failed');
}

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { data, error } = await request.supabase.rpc('campaign_crowns', { p_campaign_id: request.campaignId });
  if (error) return crownError(error, request.locale);
  const crowns = parseWire(crownsWire, data);
  return crowns ? json({ success: true, crowns }) : apiError(request.locale, 'crowns.errors.failed', 500);
};

/** Asks for the gold crown and mails the owner; without the mail the request never was */
async function askForCrown({ supabase, campaignId, userId, locale }: ContentRequest, context: APIContext): Promise<Response> {
  const service = createSupabaseServiceClient();
  if (!service) return apiError(locale, 'crowns.errors.mailFailed', 503);
  const { data, error } = await supabase.rpc('request_campaign_crown', { p_campaign_id: campaignId });
  if (error) return crownError(error, locale);
  const asked = data[0];
  if (!asked) return apiError(locale, 'crowns.errors.failed', 500);

  let mailed = false;
  try {
    const [owner, campaign, people] = await Promise.all([
      service.auth.admin.getUserById(asked.owner_id),
      service.from('campaigns').select('title, public_id').eq('id', campaignId).maybeSingle(),
      service.from('profiles').select('id, display_name, username').in('id', [asked.owner_id, userId]),
    ]);
    const address = owner.data.user?.email;
    if (address && campaign.data && !people.error) {
      const nameOf = (id: string) => {
        const person = people.data.find((row) => row.id === id);
        return person?.display_name || person?.username || '';
      };
      mailed = await sendMail(
        crownRequestMail({
          requestId: asked.request_id,
          to: address,
          locale: mailLocale(owner.data.user?.user_metadata ?? {}),
          look: mailLook(owner.data.user?.user_metadata),
          ownerName: nameOf(asked.owner_id),
          requesterName: nameOf(userId),
          title: campaign.data.title,
          absentDays: asked.absent_days,
          dueAt: asked.due_at,
          link: new URL(campaignPath(campaign.data.public_id), context.url.origin).href,
        }),
      );
    } else {
      logApiError('crowns', 'Reading the owner failed', owner.error ?? campaign.error ?? people.error);
    }
  } catch (err) {
    logApiError('crowns', 'Preparing the mail failed', err);
  }

  const { data: started, error: startError } = await service.rpc('start_crown_request', { p_request_id: asked.request_id, p_mailed: mailed });
  if (startError) {
    logApiError('crowns', 'Starting the request failed', startError);
    return apiError(locale, 'crowns.errors.failed', 500);
  }
  return started ? json({ success: true }) : apiError(locale, 'crowns.errors.mailFailed', 503);
}

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, campaignId, locale } = request;
  const body = await readJsonObject(context.request, ['action', 'userId'], 500);
  if (!body.ok) return apiError(locale, 'api.invalidRequest', body.status);
  const { action, userId } = body.value;

  if (action === 'deputy') {
    if (userId !== null && !isUuid(userId)) return apiError(locale, 'api.invalidRequest', 400);
    // The function takes null (takes the crown back); the generated type doesn't know nullable arguments
    const { error } = await supabase.rpc('set_campaign_deputy', { p_campaign_id: campaignId, p_user_id: userId! });
    return error ? crownError(error, locale) : json({ success: true });
  }
  if (userId !== undefined) return apiError(locale, 'api.invalidRequest', 400);
  if (action === 'request') return askForCrown(request, context);
  if (action === 'end') {
    const { data, error } = await supabase.rpc('end_crown_request', { p_campaign_id: campaignId });
    return error ? crownError(error, locale) : json({ success: true, outcome: data });
  }
  return apiError(locale, 'api.invalidRequest', 400);
};
