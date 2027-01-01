/**
 * GET/PATCH/DELETE /api/campaigns/<id>/settings: campaign title, description,
 * languages, cover, modules and rules for DMs; deletion by
 * the owner.
 */
import type { APIRoute } from 'astro';
import { bannerPresetOf } from '../../../../lib/art';
import { campaignCropsToJson, parseCampaignCrops } from '../../../../lib/images/campaignCrops';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { canManageCampaign, hasCampaignRight } from '../../../../lib/rbac';
import type { CampaignRole, TablesUpdate } from '../../../../types/database.types';
import { parseCampaignModules, parseModulesInput } from '../../../../lib/campaign/modules';
import { parseApprovalMode, withApprovalMode } from '../../../../lib/campaign/approvalMode';
import { parseUnitChoice, withUnitChoice } from '../../../../lib/campaign/units';
import { withSpellsAfterRest } from '../../../../lib/campaign/spellRule';
import { parseSupplyRules, withSupplyRules } from '../../../../lib/campaign/supplyRules';
import { parseEncounterOptionsInput, withEncounterOptions } from '../../../../lib/encounters/settings';
import { parseJournalSettingsInput, withJournalSettings } from '../../../../lib/journal/entry';
import { parseCampaignLanguages } from '../../../../lib/campaign/wizard';
import { readJsonOrNull } from '../../../../lib/http';
import { hasOnly, isObject, isText, isUuid } from '../../../../lib/validate';
import { campaignRoleOf } from '../../../../lib/campaign/roles';
import { toCampaign } from '../../../../lib/campaign/campaign';
import { parseAssetProxyUrl } from '../../../../lib/assets';
import { parseMessageRetention } from '../../../../lib/campaign/messages';
import { parseCharacterRulesInput } from '../../../../lib/campaign/rules';
import { deleteMedia, limitErrorResponse, mediaWithPreview } from '../../../../lib/storage/media';
import { startRemoval } from '../../../../lib/storage/removals';
import { resolveLocale, translate } from '../../../../i18n';
import { againAfterDeadlock, apiError, dbErrorResponse, logApiError } from '../../../../lib/api/errors';

const SETTINGS_KEYS = [
  'title',
  'description',
  'languages',
  'thumbnail_url',
  'thumbnail_crops',
  'modules',
  'message_retention',
  'log_retention',
  'character_rules',
  'units',
  'spells_after_rest',
  'supplies',
  'approval',
  'encounters',
  'journal',
] as const;

export const GET: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const campaignId = context.params.id;

  if (!isUuid(campaignId)) {
    return new Response(
      JSON.stringify({ success: false, error: context.locals.t('api.campaign.idRequired') }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Authenticate user
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthenticated.' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const serviceClient = createSupabaseServiceClient();
  const db = serviceClient || supabase;

  // Retrieve campaign
  const { data: campaign, error: campaignError } = await db
    .from('campaigns')
    .select('*')
    .eq('id', campaignId)
    .maybeSingle();

  if (campaignError || !campaign) {
    return new Response(
      JSON.stringify({ success: false, error: context.locals.t('api.campaign.notFound') }),
      { status: 404, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Check membership
  const { data: member } = await db
    .from('campaign_members')
    .select('role')
    .eq('campaign_id', campaignId)
    .eq('user_id', currentUser.id)
    .maybeSingle();

  const isOwner = campaign.owner_id === currentUser.id;
  const userRole: CampaignRole | null = campaignRoleOf(campaign.owner_id, currentUser.id, member?.role);

  if (!isOwner && !member) {
    return new Response(
      JSON.stringify({ success: false, error: context.locals.t('api.campaign.notMember') }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Ensure default modules fallback if column does not yet exist in schema
  return new Response(
    JSON.stringify({
      success: true,
      campaign: toCampaign(campaign),
      userRole,
      canManage: canManageCampaign(userRole),
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
};

export const PATCH: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const campaignId = context.params.id;

  if (!isUuid(campaignId)) {
    return new Response(
      JSON.stringify({ success: false, error: context.locals.t('api.campaign.idRequired') }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // 1. Authenticate user
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return new Response(
      JSON.stringify({
        success: false,
        error: context.locals.t('api.unauthenticated'),
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const serviceClient = createSupabaseServiceClient();
    const db = serviceClient || supabase;

    // 2. Fetch campaign to verify existence and check owner
    const { data: existingCampaign, error: fetchError } = await db
      .from('campaigns')
      .select('*')
      .eq('id', campaignId)
      .maybeSingle();

    if (fetchError || !existingCampaign) {
      return new Response(
        JSON.stringify({ success: false, error: context.locals.t('api.campaign.notFound') }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 3. Verify the right to manage settings
    const { data: memberRecord } = await db
      .from('campaign_members')
      .select('role')
      .eq('campaign_id', campaignId)
      .eq('user_id', currentUser.id)
      .maybeSingle();
    const userRole = campaignRoleOf(existingCampaign.owner_id, currentUser.id, memberRecord?.role);

    if (!canManageCampaign(userRole)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.campaign.ownersOnly'),
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 4. Validate partial updates
    const body = await readJsonOrNull(context.request);
    if (!isObject(body) || !hasOnly(body, SETTINGS_KEYS)) {
      return apiError(context.locals.locale, 'api.invalidRequest', 400);
    }
    const updates: TablesUpdate<'campaigns'> = {
      updated_at: new Date().toISOString(),
    };

    if (body.title !== undefined) {
      const trimmedTitle = typeof body.title === 'string' ? body.title.trim() : '';
      if (trimmedTitle.length < 3 || trimmedTitle.length > 60) {
        return new Response(
          JSON.stringify({
            success: false,
            error: context.locals.t('api.campaign.titleLength'),
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      updates.title = trimmedTitle;
    }

    if (body.description !== undefined) {
      const trimmedDesc =
        typeof body.description === 'string' && body.description.trim().length > 0
          ? body.description.trim()
          : null;
      if (trimmedDesc && trimmedDesc.length > 2000) {
        return new Response(
          JSON.stringify({
            success: false,
            error: context.locals.t('api.campaign.descriptionLength'),
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      updates.description = trimmedDesc;
    }

    if (body.languages !== undefined) {
      const languages = parseCampaignLanguages(body.languages);
      if (!languages) {
        return new Response(
          JSON.stringify({
            success: false,
            error: context.locals.t('api.campaign.languageRequired'),
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      updates.languages = languages;
    }

    // Thumbnail: only covers uploaded for this campaign or by this user; the
    // file moves to the campaign's quota, the previous cover is deleted.
    const locale = context.locals.locale || resolveLocale(context);
    let replacedThumbnail: ReturnType<typeof parseAssetProxyUrl> = null;
    if (body.thumbnail_url !== undefined) {
      const requested = typeof body.thumbnail_url === 'string' ? body.thumbnail_url.trim() : '';
      const previous = existingCampaign.thumbnail_url ? parseAssetProxyUrl(existingCampaign.thumbnail_url) : null;
      if (requested !== (existingCampaign.thumbnail_url ?? '')) {
        // A default banner (public/art) needs no upload and no quota
        if (requested && !bannerPresetOf(requested)) {
          const ref = parseAssetProxyUrl(requested);
          if (!serviceClient || ref?.bucket !== 'campaign-thumbnails') {
            return new Response(
              JSON.stringify({ success: false, error: translate(locale, 'storage.invalidThumbnail') }),
              { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
          }
          const { data: assigned, error: assignError } = await serviceClient.rpc('assign_media_to_campaign', {
            p_user_id: currentUser.id,
            p_bucket_id: ref.bucket,
            p_object_path: ref.path,
            p_campaign_id: campaignId,
          });
          const limitResponse = limitErrorResponse(assignError, locale);
          if (limitResponse) return limitResponse;
          if (assignError || !assigned) {
            return new Response(
              JSON.stringify({ success: false, error: translate(locale, 'storage.invalidThumbnail') }),
              { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
          }
        }
        updates.thumbnail_url = requested || null;
        // A new image starts without crops unless the request brings them
        if (body.thumbnail_crops === undefined) updates.thumbnail_crops = {};
        replacedThumbnail = previous;
      }
    }
    if (body.thumbnail_crops !== undefined) {
      updates.thumbnail_crops = campaignCropsToJson(parseCampaignCrops(body.thumbnail_crops));
    }

    if (body.message_retention !== undefined) {
      const retention = parseMessageRetention(body.message_retention);
      if (!retention) {
        return new Response(
          JSON.stringify({ success: false, error: translate(locale, 'campaignWizard.validation.retentionInvalid') }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      updates.message_retention_mode = retention.mode;
      updates.message_retention_days = retention.days;
      updates.message_retention_sessions = retention.sessions;
    }

    if (body.log_retention !== undefined) {
      const retention = parseMessageRetention(body.log_retention);
      if (!retention) {
        return new Response(
          JSON.stringify({ success: false, error: translate(locale, 'campaignWizard.validation.retentionInvalid') }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      updates.log_retention_mode = retention.mode;
      updates.log_retention_days = retention.days;
      updates.log_retention_sessions = retention.sessions;
    }

    if (body.character_rules !== undefined) {
      const rules = parseCharacterRulesInput(body.character_rules);
      if (!rules) {
        return new Response(
          JSON.stringify({ success: false, error: translate(locale, 'campaignWizard.validation.rulesInvalid') }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      updates.character_rules = { ...rules };
    }

    if (body.units !== undefined) {
      const units = parseUnitChoice(body.units);
      if (!units) return apiError(context.locals.locale, 'api.invalidRequest', 400);
      updates.module_settings = withUnitChoice(existingCampaign.module_settings, units);
    }

    if (body.spells_after_rest !== undefined) {
      if (typeof body.spells_after_rest !== 'boolean') return apiError(context.locals.locale, 'api.invalidRequest', 400);
      updates.module_settings = withSpellsAfterRest(updates.module_settings ?? existingCampaign.module_settings, body.spells_after_rest);
    }

    if (body.supplies !== undefined) {
      const supplies = parseSupplyRules(body.supplies);
      if (!supplies) return apiError(context.locals.locale, 'api.invalidRequest', 400);
      updates.module_settings = withSupplyRules(updates.module_settings ?? existingCampaign.module_settings, supplies);
    }

    if (body.approval !== undefined) {
      const approval = parseApprovalMode(body.approval);
      if (!approval) return apiError(context.locals.locale, 'api.invalidRequest', 400);
      updates.module_settings = withApprovalMode(updates.module_settings ?? existingCampaign.module_settings, approval);
    }

    if (body.encounters !== undefined) {
      const options = parseEncounterOptionsInput(body.encounters);
      if (!options) return apiError(context.locals.locale, 'api.invalidRequest', 400);
      updates.module_settings = withEncounterOptions(updates.module_settings ?? existingCampaign.module_settings, options);
    }

    if (body.journal !== undefined) {
      const journal = parseJournalSettingsInput(body.journal);
      if (!journal) return apiError(context.locals.locale, 'api.invalidRequest', 400);
      updates.module_settings = withJournalSettings(updates.module_settings ?? existingCampaign.module_settings, journal);
    }

    if (body.modules !== undefined) {
      const modules = parseModulesInput(body.modules, parseCampaignModules(existingCampaign.modules));
      if (!modules) return apiError(context.locals.locale, 'api.invalidRequest', 400);
      updates.modules = modules;
    }

    // 5. Apply update in database
    const { data: updatedCampaign, error: updateError } = await db
      .from('campaigns')
      .update(updates)
      .eq('id', campaignId)
      .select('*')
      .single();

    if (updateError) return dbErrorResponse(updateError, locale, 'campaigns', 'api.campaign.updateFailed');
    if (!updatedCampaign) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.campaign.updateFailed'),
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (replacedThumbnail && serviceClient) {
      await deleteMedia(
        serviceClient,
        replacedThumbnail.bucket,
        await mediaWithPreview(serviceClient, replacedThumbnail.bucket, replacedThumbnail.path)
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        campaign: toCampaign(updatedCampaign),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    logApiError('campaigns', 'Settings request threw', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: context.locals.t('api.serverError'),
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

export const DELETE: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const campaignId = context.params.id;

  if (!isUuid(campaignId)) {
    return new Response(
      JSON.stringify({ success: false, error: context.locals.t('api.campaign.idRequired') }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // 1. Authenticate user
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return new Response(
      JSON.stringify({
        success: false,
        error: context.locals.t('api.unauthenticated'),
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const serviceClient = createSupabaseServiceClient();
    const db = serviceClient || supabase;

    // 2. Fetch campaign to verify existence and check owner
    const { data: existingCampaign, error: fetchError } = await db
      .from('campaigns')
      .select('*')
      .eq('id', campaignId)
      .maybeSingle();

    if (fetchError || !existingCampaign) {
      return new Response(
        JSON.stringify({ success: false, error: context.locals.t('api.campaign.notFound') }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 3. Strict check: ONLY owner can delete the campaign!
    if (!hasCampaignRight(null, 'delete_campaign', { isOwner: existingCampaign.owner_id === currentUser.id })) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.campaign.ownerOnly'),
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 4. Validate confirmation campaign title
    // Required: deleting is irreversible, so only the typed title confirms it.
    const body = await readJsonOrNull(context.request);
    const confirmTitle = isObject(body) && isText(body.confirmTitle, 200) ? body.confirmTitle.trim() : '';

    if (confirmTitle.toLowerCase() !== existingCampaign.title.trim().toLowerCase()) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.campaign.titleMismatch'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 5. Delete the record (cascade deletes members, messages, usage rows). The
    //    database puts the files on the list of removals in the same step, so a
    //    failed delete leaves the campaign with all its files.
    const { error: deleteError } = await againAfterDeadlock(() => db.from('campaigns').delete().eq('id', campaignId));

    const limit = limitErrorResponse(deleteError, context.locals.locale);
    if (limit) return limit;
    if (deleteError) {
      logApiError('campaigns', 'Deleting the campaign failed', deleteError);
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.campaign.deleteFailed'),
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    startRemoval();

    return new Response(
      JSON.stringify({
        success: true,
        message: context.locals.t('api.campaign.deleted'),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    logApiError('campaigns', 'Settings request threw', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: context.locals.t('api.serverError'),
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
