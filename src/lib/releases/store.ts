/**
 * Server side of the release notes (plan
 * 20261221_plan_next_stage/01_versioning.md, phase 3): the published notes of
 * the table `release_notes`, read with the service role and kept for a minute,
 * because every page asks whether notes wait. A failed read keeps the last
 * answer; without one the notes that came with the build show.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../types/database.types';
import { logApiError } from '../api/errors';
import { createSupabaseServiceClient } from '../supabase';
import { ONLINE_NOTES } from './catalog';
import { isReleaseId, noteOf, parseNoteContent, publishedNotes, type Reader, type ReleaseNote } from './notes';

const TTL_MS = 60_000;
let cached: { at: number; notes: readonly ReleaseNote[] } | null = null;

const online = [...ONLINE_NOTES.values()];

/** After an admin's change, so this server shows it at once */
export function forgetReleaseNotes(): void {
  cached = null;
}

/** Every note members may read, newest first, before the role filter */
export async function loadReleaseNotes(service: SupabaseClient<Database> | null = createSupabaseServiceClient()): Promise<readonly ReleaseNote[]> {
  const now = Date.now();
  if (cached && now - cached.at < TTL_MS) return cached.notes;
  const { data, error } = service ? await service.from('release_notes').select('id, published').not('published', 'is', null) : { data: null, error: null };
  if (error) logApiError('releases', 'Loading published notes failed', error);
  if (!data) {
    // Try again after the usual time instead of on every request
    cached = { at: now, notes: cached?.notes ?? publishedNotes(online, []) };
    return cached.notes;
  }
  const published = data.flatMap((row) => {
    const content = isReleaseId(row.id) ? parseNoteContent(row.published) : null;
    return content ? [noteOf(row.id, content)] : [];
  });
  cached = { at: now, notes: publishedNotes(online, published) };
  return cached.notes;
}

const DM_ROLES = ['owner', 'co_owner', 'dm'];
const PLAYER_ROLES = ['player', 'guest'];

/** The reader's roles across campaigns, for notes meant for DM roles or players; null when they can't be read */
export async function readerOf(supabase: SupabaseClient<Database>, userId: string): Promise<Reader | null> {
  const { data, error } = await supabase.from('campaign_members').select('role').eq('user_id', userId);
  if (error) {
    logApiError('releases', 'Loading roles failed', error);
    return null;
  }
  const roles = (data ?? []).map((row) => row.role);
  return { dm: roles.some((role) => DM_ROLES.includes(role)), player: roles.some((role) => PLAYER_ROLES.includes(role)) };
}
