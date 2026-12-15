/**
 * POST /api/campaigns/<id>/owner: transfers ownership to a co-owner or DM, who
 * already holds the DM key.
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../../lib/supabase';
import { json, readJsonObject } from '../../../../lib/http';
import { limitErrorResponse } from '../../../../lib/storage/media';
import { TRANSFER_PREVIOUS_ROLES } from '../../../../lib/campaign/roles';
import { UUID } from '../../../../lib/characters/server';
import { resolveLocale, type Locale, translate } from '../../../../i18n';

const ERROR_DETAILS: Record<string, [key: string, status: number]> = {
  forbidden: ['forbidden', 403],
  invalid_target: ['invalidTarget', 400],
  invalid_role: ['invalidRole', 400],
};

const failure = (key: string, status: number, locale: Locale) =>
  json({ success: false, error: translate(locale, `campaignWizard.transfer.errors.${key}`) }, status);

/**
 * Hands the campaign to another member (plan section 6.3). Only the owner may
 * call it; the database function checks everything and changes owner and
 * roles in one transaction.
 * Body: `{ newOwnerId, previousRole }`
 */
export const POST: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return failure('forbidden', 401, locale);

  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return failure('invalidRequest', 400, locale);

  const body = await readJsonObject(context.request, ['newOwnerId', 'previousRole'], 1_000);
  const { newOwnerId, previousRole } = body.ok ? body.value : {};
  if (typeof newOwnerId !== 'string' || !UUID.test(newOwnerId)) return failure('invalidTarget', 400, locale);
  if (typeof previousRole !== 'string' || !(TRANSFER_PREVIOUS_ROLES as readonly string[]).includes(previousRole)) {
    return failure('invalidRole', 400, locale);
  }

  const { error } = await supabase.rpc('transfer_campaign_ownership', {
    p_campaign_id: campaignId,
    p_new_owner_id: newOwnerId,
    p_previous_role: previousRole,
  });
  if (error) {
    const limit = limitErrorResponse(error, locale);
    if (limit) return limit;
    const known = error.details ? ERROR_DETAILS[error.details] : undefined;
    if (known) return failure(known[0], known[1], locale);
    console.error('[campaigns] Ownership transfer failed:', error.code);
    return failure('failed', 500, locale);
  }
  return json({ success: true });
};
