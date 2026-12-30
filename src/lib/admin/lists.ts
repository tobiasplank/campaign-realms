/**
 * Accounts and campaigns of the admin area (redesign, stage 11): the newest
 * ones for the page, and what a search finds among all of them
 * (/api/admin/users, /api/admin/campaigns). Campaigns come with metadata and
 * quotas only, never with content ([SEC-1]).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../types/database.types';
import { logApiError } from '../api/errors';
import { allPages, idChunks } from '../api/paging';
import { escapeLike } from '../validate';

type Db = SupabaseClient<Database>;

/** Rows the page and one search show at most */
export const ADMIN_ROWS = 100;
const QUERY_MAX = 100;

export interface AdminUserRow {
  id: string;
  username: string;
  displayName: string | null;
  email: string | null;
  avatarUrl: string | null;
  isAdmin: boolean;
  isBanned: boolean;
  mfaEnabled: boolean;
}

export interface AdminCampaignRow {
  id: string;
  title: string;
  ownerUsername: string | null;
  memberCount: number;
  storageBytes: number;
  isSuspended: boolean;
  isArchived: boolean;
  suspensionReason: string | null;
}

/** Null when they could not be read. Email addresses live only in auth.users; the function joins them for the service role */
export async function loadAdminUsers(db: Db, query = ''): Promise<AdminUserRow[] | null> {
  const { data, error } = await db.rpc('admin_list_users', { p_query: query.slice(0, QUERY_MAX) || undefined, p_limit: ADMIN_ROWS });
  if (error) {
    logApiError('admin', 'Loading the accounts failed', error);
    return null;
  }
  return data.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name || null,
    email: row.email || null,
    avatarUrl: row.avatar_url || null,
    isAdmin: row.is_admin === true,
    isBanned: row.is_banned === true,
    mfaEnabled: row.mfa_enabled === true,
  }));
}

/** Rows of every chunk of ids; null when one fails */
async function ofIds<T>(ids: readonly string[], load: (chunk: string[]) => Promise<T[] | null>): Promise<T[] | null> {
  const parts = await Promise.all(idChunks(ids).map(load));
  return parts.some((part) => part === null) ? null : parts.flatMap((part) => part ?? []);
}

/** Null when they could not be read */
export async function loadAdminCampaigns(db: Db, query = ''): Promise<AdminCampaignRow[] | null> {
  const newest = db.from('campaigns').select('id, owner_id, title, is_suspended, suspension_reason, is_archived').order('created_at', { ascending: false }).limit(ADMIN_ROWS);
  const { data, error } = await (query ? newest.ilike('title', `%${escapeLike(query.slice(0, QUERY_MAX))}%`) : newest);
  if (error) {
    logApiError('admin', 'Loading the campaigns failed', error);
    return null;
  }
  const ids = data.map((row) => row.id);
  const [owners, members, storage, maps] = await Promise.all([
    ofIds([...new Set(data.map((row) => row.owner_id))], (chunk) => allPages('admin', (from, to) => db.from('profiles').select('id, username').in('id', chunk).order('id').range(from, to))),
    ofIds(ids, (chunk) => allPages('admin', (from, to) => db.from('campaign_members').select('campaign_id').in('campaign_id', chunk).order('id').range(from, to))),
    ofIds(ids, (chunk) => allPages('admin', (from, to) => db.from('storage_usage').select('subject_id, text_bytes, media_bytes').eq('subject_type', 'campaign').in('subject_id', chunk).order('subject_id').range(from, to))),
    ofIds(ids, (chunk) => allPages('admin', (from, to) => db.from('campaign_map_usage').select('campaign_id, bytes').in('campaign_id', chunk).order('campaign_id').range(from, to))),
  ]);
  if (!owners || !members || !storage || !maps) return null;

  const names = new Map(owners.map((row) => [row.id, row.username]));
  const seats = new Map<string, number>();
  for (const row of members) seats.set(row.campaign_id, (seats.get(row.campaign_id) ?? 0) + 1);
  const bytes = new Map(storage.map((row) => [row.subject_id, row.text_bytes + row.media_bytes]));
  for (const row of maps) bytes.set(row.campaign_id, (bytes.get(row.campaign_id) ?? 0) + row.bytes);
  return data.map((row) => ({
    id: row.id,
    title: row.title,
    ownerUsername: names.get(row.owner_id) ?? null,
    memberCount: seats.get(row.id) ?? 1,
    storageBytes: bytes.get(row.id) ?? 0,
    isSuspended: row.is_suspended === true,
    isArchived: row.is_archived === true,
    suspensionReason: row.suspension_reason || null,
  }));
}
