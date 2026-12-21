/**
 * GET/POST /api/user/releases: the "What's new" notes (phase 7, plan
 * 20261219_plan_ui_feedback_round.md). GET answers the dialog in the
 * request's language: `?view=unseen` the notes waiting for the account,
 * `?view=recent` the newest notes for the menu entry. POST `{ ids }` stores
 * notes as seen in the account metadata, so every device follows it.
 */
import type { APIRoute } from 'astro';
import { logApiError } from '../../../lib/api/errors';
import { json, readJsonObject } from '../../../lib/http';
import { RELEASE_NOTES } from '../../../lib/releases/catalog';
import { DIALOG_SLIDES_MAX, markSeen, newestFirst, readSeenReleases, readerSees, releaseDialog, unseenNotes, type Reader } from '../../../lib/releases/notes';
import type { SupabaseClient } from '@supabase/supabase-js';

const DM_ROLES = ['owner', 'co_owner', 'dm'];
const PLAYER_ROLES = ['player', 'guest'];
const IDS_MAX = 60;

/** The reader's roles across campaigns, for notes meant for DM roles or players */
async function readerOf(supabase: SupabaseClient, userId: string): Promise<Reader | null> {
  const { data, error } = await supabase.from('campaign_members').select('role').eq('user_id', userId);
  if (error) {
    logApiError('Releases API', 'Loading roles failed', error);
    return null;
  }
  const roles = (data ?? []).map((row) => row.role);
  return { dm: roles.some((role) => DM_ROLES.includes(role)), player: roles.some((role) => PLAYER_ROLES.includes(role)) };
}

export const GET: APIRoute = async ({ locals, url }) => {
  if (!locals.user) return json({ success: false, error: locals.t('api.unauthenticated') }, 401);
  const view = url.searchParams.get('view');
  if (view !== 'unseen' && view !== 'recent') return json({ success: false, error: locals.t('api.invalidRequest') }, 400);

  const {
    data: { user },
    error: authError,
  } = await locals.supabase.auth.getUser();
  if (authError || !user) return json({ success: false, error: locals.t('api.unauthenticated') }, 401);

  const reader = await readerOf(locals.supabase, user.id);
  if (!reader) return json({ success: false, error: locals.t('api.serverError') }, 500);

  const visible = RELEASE_NOTES.filter((note) => readerSees(note, reader));
  const unseen = unseenNotes(RELEASE_NOTES, readSeenReleases(user.user_metadata), user.created_at);
  const notes = view === 'unseen' ? unseen.filter((note) => readerSees(note, reader)) : newestFirst(visible).slice(0, DIALOG_SLIDES_MAX);
  // Notes meant for other roles count as seen as well, so they never wait
  return json({ success: true, ...releaseDialog(notes, locals.locale), unseen: unseen.map((note) => note.id) });
};

export const POST: APIRoute = async ({ locals, request }) => {
  if (!locals.user) return json({ success: false, error: locals.t('api.unauthenticated') }, 401);
  const body = await readJsonObject(request, ['ids']);
  const ids = body.ok ? body.value.ids : undefined;
  if (!Array.isArray(ids) || ids.length > IDS_MAX || !ids.every((id) => typeof id === 'string' && RELEASE_NOTES.some((note) => note.id === id))) {
    return json({ success: false, error: locals.t('api.invalidRequest') }, body.ok ? 400 : body.status);
  }

  const {
    data: { user },
    error: authError,
  } = await locals.supabase.auth.getUser();
  if (authError || !user) return json({ success: false, error: locals.t('api.unauthenticated') }, 401);

  const seen = markSeen(RELEASE_NOTES, readSeenReleases(user.user_metadata), ids);
  const { error } = await locals.supabase.auth.updateUser({ data: { releases: { seen } } });
  if (error) {
    logApiError('Releases API', 'Saving seen notes failed', error);
    return json({ success: false, error: locals.t('api.releases.failed') }, 500);
  }
  return json({ success: true });
};
