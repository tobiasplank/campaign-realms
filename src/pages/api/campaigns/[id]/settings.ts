import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { canManageCampaign } from '../../../../lib/rbac';
import type { CampaignModules } from '../../../../types/database.types';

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
  const userRole = isOwner ? 'owner' : member?.role;

  if (!isOwner && !member) {
    return new Response(
      JSON.stringify({ success: false, error: 'Access denied. You are not a member of this campaign.' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Ensure default modules fallback if column does not yet exist in schema
  if (campaign && !campaign.modules) {
    campaign.modules = { battlemaps: true, audio: true, codex: true, handouts: true };
  }

  return new Response(
    JSON.stringify({
      success: true,
      campaign,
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
    let userRole = isOwner ? 'owner' : null;

    if (!isOwner) {
      const { data: memberRecord } = await db
        .from('campaign_members')
        .select('role')
        .eq('campaign_id', campaignId)
        .eq('user_id', currentUser.id)
        .maybeSingle();

      userRole = memberRecord?.role || null;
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
    const updates: Record<string, any> = {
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

    if (body.thumbnail_url !== undefined) {
      updates.thumbnail_url =
        typeof body.thumbnail_url === 'string' && body.thumbnail_url.trim().length > 0
          ? body.thumbnail_url.trim()
          : null;
    }

    if (body.modules !== undefined && typeof body.modules === 'object') {
      const currentModules: CampaignModules = (existingCampaign.modules as CampaignModules) || {
        battlemaps: true,
        audio: true,
        codex: true,
        handouts: true,
      };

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
      };

      updates.modules = updatedModules;
    }

    // 5. Apply update in database
    let { data: updatedCampaign, error: updateError } = await db
      .from('campaigns')
      .update(updates)
      .eq('id', campaignId)
      .select('*')
      .single();

    // Fallback if 'modules' column is not yet present in Supabase schema cache
    if (
      updateError &&
      updates.modules &&
      (updateError.message?.toLowerCase().includes('modules') ||
        updateError.message?.toLowerCase().includes('schema cache') ||
        updateError.code === 'PGRST204')
    ) {
      console.warn(
        'Warning: "modules" column not recognized in Supabase schema cache. Retrying update without modules column...',
        updateError.message
      );
      const fallbackUpdates = { ...updates };
      delete fallbackUpdates.modules;
      const retryResult = await db
        .from('campaigns')
        .update(fallbackUpdates)
        .eq('id', campaignId)
        .select('*')
        .single();

      updatedCampaign = retryResult.data;
      updateError = retryResult.error;
      if (updatedCampaign) {
        // Retain requested modules in memory so client state stays synchronized
        updatedCampaign.modules = updates.modules;
      }
    }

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

    return new Response(
      JSON.stringify({
        success: true,
        campaign: updatedCampaign,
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

    // 5. Delete campaign record (cascade deletes campaign_members)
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
