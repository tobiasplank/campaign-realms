import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';
import type { CampaignModules } from '../../../types/database.types';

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
        error: 'Unauthenticated. Please sign in to create a campaign.',
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // 1b. Server-side check: Platform administrators cannot create campaigns
  const serviceClient = createSupabaseServiceClient();
  const db = serviceClient || supabase;

  const { data: creatorProfile } = await db
    .from('profiles')
    .select('is_admin')
    .eq('id', currentUser.id)
    .maybeSingle();

  if (currentUser.app_metadata?.is_admin || creatorProfile?.is_admin) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Administrators are not permitted to create campaigns.',
      }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await context.request.json();
    const { title, description, languages, thumbnail_url, modules } = body;

    // 2. Validate title (3 - 60 chars)
    const trimmedTitle = typeof title === 'string' ? title.trim() : '';
    if (!trimmedTitle || trimmedTitle.length < 3 || trimmedTitle.length > 60) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Campaign title must be between 3 and 60 characters.',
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
          error: 'Description cannot exceed 2000 characters.',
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
          error: 'At least one campaign language must be selected.',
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
    };

    // 6. Validate thumbnail_url
    const validThumbnail =
      typeof thumbnail_url === 'string' && thumbnail_url.trim().length > 0
        ? thumbnail_url.trim()
        : null;

    // 7. Insert campaign record into Supabase
    const serviceClient = createSupabaseServiceClient();
    const db = serviceClient || supabase;

    const insertPayload: Record<string, any> = {
      owner_id: currentUser.id,
      title: trimmedTitle,
      description: trimmedDescription,
      languages: cleanedLanguages,
      thumbnail_url: validThumbnail,
      modules: campaignModules,
      max_seats: 6,
      storage_bytes_used: 0,
      is_suspended: false,
      is_archived: false,
    };

    let { data: campaign, error: campaignError } = await db
      .from('campaigns')
      .insert(insertPayload)
      .select('id, title')
      .single();

    // Fallback if 'modules' column is not yet present in Supabase schema cache
    if (
      campaignError &&
      (campaignError.message?.toLowerCase().includes('modules') ||
        campaignError.message?.toLowerCase().includes('schema cache') ||
        campaignError.code === 'PGRST204')
    ) {
      console.warn(
        'Warning: "modules" column not recognized in Supabase schema cache. Retrying insert without modules column...',
        campaignError.message
      );
      delete insertPayload.modules;
      const retryResult = await db
        .from('campaigns')
        .insert(insertPayload)
        .select('id, title')
        .single();

      campaign = retryResult.data;
      campaignError = retryResult.error;
    }

    if (campaignError || !campaign) {
      console.error('Error creating campaign:', campaignError);
      return new Response(
        JSON.stringify({
          success: false,
          error: campaignError?.message || 'Failed to create campaign record.',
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

    if (memberError) {
      console.error('Error adding owner to campaign_members:', memberError);
      // Even if member table fails, log warning; service client ensures permission
    }

    return new Response(
      JSON.stringify({
        success: true,
        campaignId: campaign.id,
        title: campaign.title,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Internal server error while creating campaign.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
