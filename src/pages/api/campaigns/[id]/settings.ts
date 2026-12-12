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
import { deleteCampaignMedia, deleteMedia, limitErrorResponse, mediaWithPreview } from '../../../../lib/storage/media';
import { t, resolveLocale } from '../../../../i18n';

export const GET: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const campaignId = context.params.id;

  if (!campaignId) {
    return new Response(
      JSON.stringify({ success: false, error: 'Campaign ID parameter is required.' }),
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
      JSON.stringify({ success: false, error: 'Campaign not found.' }),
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
      JSON.stringify({ success: false, error: 'Access denied. You are not a member of this campaign.' }),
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
      JSON.stringify({ success: false, error: 'Campaign ID parameter is required.' }),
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
        error: 'Unauthenticated. Please sign in to update campaign settings.',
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
        JSON.stringify({ success: false, error: 'Campaign not found.' }),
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
          error: 'Forbidden. Only the campaign owner or co-owners can alter settings and modules.',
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
            error: 'Campaign title must be between 3 and 60 characters.',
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
            error: 'Description cannot exceed 2000 characters.',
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
            error: 'At least one campaign language must be specified.',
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
              JSON.stringify({ success: false, error: t('storage.invalidThumbnail', {}, locale) }),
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
              JSON.stringify({ success: false, error: t('storage.invalidThumbnail', {}, locale) }),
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
          JSON.stringify({ success: false, error: t('campaignWizard.validation.retentionInvalid', {}, locale) }),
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
          JSON.stringify({ success: false, error: t('campaignWizard.validation.retentionInvalid', {}, locale) }),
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
          JSON.stringify({ success: false, error: t('campaignWizard.validation.rulesInvalid', {}, locale) }),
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

    if (updateError || !updatedCampaign) {
      console.error('Error updating campaign settings:', updateError);
      return new Response(
        JSON.stringify({
          success: false,
          error: updateError?.message || 'Failed to update campaign settings.',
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
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Internal server error updating campaign settings.',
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
      JSON.stringify({ success: false, error: 'Campaign ID parameter is required.' }),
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
        error: 'Unauthenticated. Please sign in to delete campaign.',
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
        JSON.stringify({ success: false, error: 'Campaign not found.' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 3. Strict check: ONLY owner can delete the campaign!
    if (existingCampaign.owner_id !== currentUser.id) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Forbidden. Only the campaign owner can delete the campaign.',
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
          error: 'Campaign title confirmation does not match.',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 5. Files first (the storage API can't be reached from the database),
    //    then the record (cascade deletes members, messages, usage rows).
    if (serviceClient) await deleteCampaignMedia(serviceClient, campaignId);

    const { error: deleteError } = await db
      .from('campaigns')
      .delete()
      .eq('id', campaignId);

    if (deleteError) {
      console.error('Error deleting campaign:', deleteError);
      return new Response(
        JSON.stringify({
          success: false,
          error: deleteError.message || 'Failed to delete campaign.',
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Campaign successfully deleted.',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Internal server error deleting campaign.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
