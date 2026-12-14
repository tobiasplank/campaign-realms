import type { APIRoute } from 'astro';
import { CAMPAIGN_IMAGE_USES, cropsToJson, parseImageCrops } from '../../../../lib/images/crop';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { canManageCampaign } from '../../../../lib/rbac';
import type { CampaignModules, CampaignRole, TablesUpdate } from '../../../../types/database.types';
import { parseCampaignModules } from '../../../../lib/campaign/modules';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { toCampaign } from '../../../../lib/campaign/campaign';
import { parseAssetProxyUrl } from '../../../../lib/assets';
import { parseMessageRetention } from '../../../../lib/campaign/messages';
import { parseCharacterRulesInput } from '../../../../lib/campaign/rules';
import { campaignMedia, deleteMedia, deleteMediaGroups, limitErrorResponse, mediaWithPreview } from '../../../../lib/storage/media';
import { resolveLocale, translate } from '../../../../i18n';
import { dbErrorResponse, logApiError } from '../../../../lib/api/errors';

export const GET: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const campaignId = context.params.id;

  if (!campaignId) {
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
  const userRole: CampaignRole | null = isOwner ? 'owner' : toCampaignRole(member?.role);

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

  if (!campaignId) {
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

    // 3. Verify user's role and management permission (owner or co_owner)
    const isOwner = existingCampaign.owner_id === currentUser.id;
    let userRole: CampaignRole | null = isOwner ? 'owner' : null;

    if (!isOwner) {
      const { data: memberRecord } = await db
        .from('campaign_members')
        .select('role')
        .eq('campaign_id', campaignId)
        .eq('user_id', currentUser.id)
        .maybeSingle();

      userRole = toCampaignRole(memberRecord?.role);
    }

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
    const body = await context.request.json();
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
      if (!Array.isArray(body.languages) || body.languages.length === 0) {
        return new Response(
          JSON.stringify({
            success: false,
            error: context.locals.t('api.campaign.languageRequired'),
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      updates.languages = body.languages
        .filter((l: any) => typeof l === 'string' && l.trim().length > 0)
        .map((l: string) => l.trim().toLowerCase());
    }

    // Thumbnail: only covers uploaded for this campaign or by this user; the
    // file moves to the campaign's quota, the previous cover is deleted.
    const locale = context.locals.locale || resolveLocale(context);
    let replacedThumbnail: ReturnType<typeof parseAssetProxyUrl> = null;
    if (body.thumbnail_url !== undefined) {
      const requested = typeof body.thumbnail_url === 'string' ? body.thumbnail_url.trim() : '';
      const previous = existingCampaign.thumbnail_url ? parseAssetProxyUrl(existingCampaign.thumbnail_url) : null;
      if (requested !== (existingCampaign.thumbnail_url ?? '')) {
        if (requested) {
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
      updates.thumbnail_crops = cropsToJson(parseImageCrops(body.thumbnail_crops, CAMPAIGN_IMAGE_USES));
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

    if (body.modules !== undefined && typeof body.modules === 'object') {
      const currentModules = parseCampaignModules(existingCampaign.modules);

      const updatedModules: CampaignModules = {
        battlemaps:
          typeof body.modules.battlemaps === 'boolean'
            ? body.modules.battlemaps
            : currentModules.battlemaps,
        audio:
          typeof body.modules.audio === 'boolean'
            ? body.modules.audio
            : currentModules.audio,
        codex:
          typeof body.modules.codex === 'boolean'
            ? body.modules.codex
            : currentModules.codex,
        handouts:
          typeof body.modules.handouts === 'boolean'
            ? body.modules.handouts
            : currentModules.handouts,
        encounters:
          typeof body.modules.encounters === 'boolean'
            ? body.modules.encounters
            : currentModules.encounters,
        journal:
          typeof body.modules.journal === 'boolean'
            ? body.modules.journal
            : currentModules.journal,
        planning:
          typeof body.modules.planning === 'boolean'
            ? body.modules.planning
            : currentModules.planning,
        quests: typeof body.modules.quests === 'boolean' ? body.modules.quests : currentModules.quests,
        shops: typeof body.modules.shops === 'boolean' ? body.modules.shops : currentModules.shops,
      };

      updates.modules = updatedModules;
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

  if (!campaignId) {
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
    if (existingCampaign.owner_id !== currentUser.id) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.campaign.ownerOnly'),
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 4. Validate confirmation campaign title
    let confirmTitle = '';
    try {
      const body = await context.request.json();
      confirmTitle = typeof body?.confirmTitle === 'string' ? body.confirmTitle.trim() : '';
    } catch {
      // Body may be empty if not passed as JSON
    }

    if (confirmTitle && confirmTitle.toLowerCase() !== existingCampaign.title.trim().toLowerCase()) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.campaign.titleMismatch'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 5. List the files (the cascade removes their media rows), delete the record
    //    (cascade deletes members, messages, usage rows), then the files: a failed
    //    delete leaves the campaign with all its files.
    const media = serviceClient ? await campaignMedia(serviceClient, campaignId) : null;

    const { error: deleteError } = await db
      .from('campaigns')
      .delete()
      .eq('id', campaignId);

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

    if (serviceClient && media) await deleteMediaGroups(serviceClient, media);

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
