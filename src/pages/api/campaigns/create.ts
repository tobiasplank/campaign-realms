import type { APIRoute } from 'astro';
import { CAMPAIGN_IMAGE_USES, cropsToJson, parseImageCrops } from '../../../lib/images/crop';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';
import { readProfileFlags } from '../../../lib/auth/profileFlags';
import type { CampaignModules } from '../../../types/database.types';
import type { TablesInsert } from '../../../types/database.types';
import { parseAssetProxyUrl } from '../../../lib/assets';
import { DEFAULT_LOG_RETENTION, DEFAULT_MESSAGE_RETENTION, parseMessageRetention } from '../../../lib/campaign/messages';
import { limitErrorResponse } from '../../../lib/storage/media';
import { DEFAULT_CHARACTER_RULES, parseCharacterRulesInput } from '../../../lib/campaign/rules';
import { resolveLocale, translate } from '../../../i18n';
import { apiError, logApiError } from '../../../lib/api/errors';

export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);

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

  // 1b. Server-side check: Platform administrators cannot create campaigns
  const creatorFlags = await readProfileFlags(createSupabaseServiceClient(), currentUser.id);

  if (currentUser.app_metadata?.is_admin || creatorFlags?.isAdmin) {
    return new Response(
      JSON.stringify({
        success: false,
        error: context.locals.t('api.admin.noCreate'),
      }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await context.request.json();
    const { title, description, languages, thumbnail_url, thumbnail_crops, modules, message_retention, log_retention, character_rules } = body;
    const locale = context.locals.locale || resolveLocale(context);

    // 2. Validate title (3 - 60 chars)
    const trimmedTitle = typeof title === 'string' ? title.trim() : '';
    if (!trimmedTitle || trimmedTitle.length < 3 || trimmedTitle.length > 60) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.campaign.titleLength'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 3. Validate description (optional, max 2000 chars)
    const trimmedDescription =
      typeof description === 'string' && description.trim().length > 0
        ? description.trim()
        : null;

    if (trimmedDescription && trimmedDescription.length > 2000) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.campaign.descriptionLength'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 4. Validate languages (array of strings, at least one)
    let cleanedLanguages: string[] = ['en'];
    if (Array.isArray(languages) && languages.length > 0) {
      cleanedLanguages = languages
        .filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
        .map((l) => l.trim().toLowerCase());
    }

    if (cleanedLanguages.length === 0) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.campaign.languageRequired'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 5. Validate modules object (defaults to true for all core modules)
    const campaignModules: CampaignModules = {
      battlemaps: typeof modules?.battlemaps === 'boolean' ? modules.battlemaps : true,
      audio: typeof modules?.audio === 'boolean' ? modules.audio : true,
      codex: typeof modules?.codex === 'boolean' ? modules.codex : true,
      handouts: typeof modules?.handouts === 'boolean' ? modules.handouts : true,
      encounters: typeof modules?.encounters === 'boolean' ? modules.encounters : true,
      journal: typeof modules?.journal === 'boolean' ? modules.journal : true,
      planning: typeof modules?.planning === 'boolean' ? modules.planning : true,
      quests: typeof modules?.quests === 'boolean' ? modules.quests : true,
      shops: typeof modules?.shops === 'boolean' ? modules.shops : true,
    };

    // 6. Thumbnail: only a cover uploaded through /api/campaigns/upload-thumbnail
    //    (no external URLs, which would leak visitors' IP addresses).
    const thumbnailRef =
      typeof thumbnail_url === 'string' && thumbnail_url.trim().length > 0 ? parseAssetProxyUrl(thumbnail_url.trim()) : null;
    const validThumbnail = thumbnailRef?.bucket === 'campaign-thumbnails' ? thumbnail_url.trim() : null;

    // 6b. Message retention (the database enforces the same ranges)
    const retention = message_retention === undefined ? DEFAULT_MESSAGE_RETENTION : parseMessageRetention(message_retention);
    const logRetention = log_retention === undefined ? DEFAULT_LOG_RETENTION : parseMessageRetention(log_retention);
    if (!retention || !logRetention) {
      return new Response(
        JSON.stringify({ success: false, error: translate(locale, 'campaignWizard.validation.retentionInvalid') }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 6c. Rules for characters (the database enforces the same shape)
    const characterRules = character_rules === undefined ? DEFAULT_CHARACTER_RULES : parseCharacterRulesInput(character_rules);
    if (!characterRules) {
      return new Response(
        JSON.stringify({ success: false, error: translate(locale, 'campaignWizard.validation.rulesInvalid') }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 7. Insert campaign record into Supabase
    const serviceClient = createSupabaseServiceClient();
    const db = serviceClient || supabase;

    const insertPayload: TablesInsert<'campaigns'> = {
      owner_id: currentUser.id,
      title: trimmedTitle,
      description: trimmedDescription,
      languages: cleanedLanguages,
      thumbnail_url: validThumbnail,
      thumbnail_crops: validThumbnail ? cropsToJson(parseImageCrops(thumbnail_crops, CAMPAIGN_IMAGE_USES)) : {},
      modules: campaignModules,
      message_retention_mode: retention.mode,
      message_retention_days: retention.days,
      message_retention_sessions: retention.sessions,
      log_retention_mode: logRetention.mode,
      log_retention_days: logRetention.days,
      log_retention_sessions: logRetention.sessions,
      character_rules: { ...characterRules },
      is_suspended: false,
      is_archived: false,
    };

    const { data: campaign, error: campaignError } = await db
      .from('campaigns')
      .insert(insertPayload)
      .select('id, public_id, title')
      .single();

    const limitResponse = limitErrorResponse(campaignError, locale);
    if (limitResponse) return limitResponse;

    if (campaignError || !campaign) {
      logApiError('campaigns', 'Creating the campaign failed', campaignError);
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.campaign.createFailed'),
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 8. Add creator as Owner in campaign_members
    const { error: memberError } = await db
      .from('campaign_members')
      .insert({
        campaign_id: campaign.id,
        user_id: currentUser.id,
        role: 'owner',
      });

    // Without the owner row the creator could not open the campaign: take it back
    if (memberError) {
      logApiError('campaigns', 'Adding the owner failed', memberError);
      const { error: rollbackError } = await db.from('campaigns').delete().eq('id', campaign.id);
      if (rollbackError) logApiError('campaigns', 'Removing the campaign without owner failed', rollbackError);
      return apiError(locale, 'api.campaign.createFailed', 500);
    }

    // 9. The cover was charged to the user while the campaign didn't exist yet;
    //    move it (and its preview) to the campaign. A foreign or missing file
    //    is dropped instead of being shown.
    if (validThumbnail && thumbnailRef) {
      const { data: assigned, error: assignError } = serviceClient
        ? await serviceClient.rpc('assign_media_to_campaign', {
            p_user_id: currentUser.id,
            p_bucket_id: thumbnailRef.bucket,
            p_object_path: thumbnailRef.path,
            p_campaign_id: campaign.id,
          })
        : { data: false, error: null };
      if (assignError || !assigned) {
        await db.from('campaigns').update({ thumbnail_url: null }).eq('id', campaign.id);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        campaignId: campaign.id,
        publicId: campaign.public_id,
        title: campaign.title,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    logApiError('campaigns', 'Creating the campaign threw', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: context.locals.t('api.serverError'),
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
