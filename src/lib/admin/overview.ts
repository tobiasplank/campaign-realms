/**
 * The numbers of the admin overview (redesign, stage 11). They count every
 * account, campaign and log entry, not only the ones the lists show (F11.8);
 * a number that could not be read is null and shows as such.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '../../types/database.types';
import { logApiError } from '../api/errors';
import { allPages } from '../api/paging';
import { AVAILABLE_CAMPAIGN_MODULES, parseCampaignModules, type CampaignModuleId } from '../campaign/modules';

type Db = SupabaseClient<Database>;

export interface CampaignFacts {
  is_suspended: boolean;
  is_archived: boolean;
  modules: Json;
}

export interface CampaignNumbers {
  total: number;
  active: number;
  suspended: number;
  archived: number;
  /** How many campaigns use a module, most used first */
  modules: { id: CampaignModuleId; count: number }[];
}

/** What the rows of all campaigns say; modules as the campaign uses them (stored switches over the defaults) */
export function campaignNumbers(rows: readonly CampaignFacts[]): CampaignNumbers {
  const used = rows.map((row) => parseCampaignModules(row.modules));
  return {
    total: rows.length,
    active: rows.filter((row) => !row.is_suspended && !row.is_archived).length,
    suspended: rows.filter((row) => row.is_suspended).length,
    archived: rows.filter((row) => row.is_archived).length,
    modules: AVAILABLE_CAMPAIGN_MODULES.map(({ id }) => ({ id, count: used.filter((modules) => modules[id]).length })).sort((a, b) => b.count - a.count),
  };
}

export interface AdminOverview {
  users: { total: number | null; admins: number | null; banned: number | null; withFactor: number | null };
  campaigns: CampaignNumbers | null;
  seats: number | null;
  /** Texts, pictures and maps of all campaigns */
  storageBytes: number | null;
  logEntries: number | null;
}

/** The number of rows a head query counts; null when that failed */
export async function countRows(query: PromiseLike<{ count: number | null; error: { code?: string | null; message: string } | null }>): Promise<number | null> {
  const { count, error } = await query;
  if (error) logApiError('admin', 'Counting failed', error);
  return error ? null : count;
}

export async function loadAdminOverview(db: Db): Promise<AdminOverview> {
  const profiles = () => db.from('profiles').select('id', { count: 'exact', head: true });
  const [total, admins, banned, withFactor, campaigns, seats, storage, maps, logEntries] = await Promise.all([
    countRows(profiles()),
    countRows(profiles().eq('is_admin', true)),
    countRows(profiles().eq('is_banned', true)),
    countRows(profiles().eq('mfa_enabled', true)),
    allPages('admin', (from, to) => db.from('campaigns').select('is_suspended, is_archived, modules').order('id').range(from, to)),
    countRows(db.from('campaign_members').select('campaign_id', { count: 'exact', head: true })),
    allPages('admin', (from, to) => db.from('storage_usage').select('text_bytes, media_bytes').eq('subject_type', 'campaign').order('subject_id').range(from, to)),
    allPages('admin', (from, to) => db.from('campaign_map_usage').select('bytes').order('campaign_id').range(from, to)),
    countRows(db.from('admin_audit_logs').select('id', { count: 'exact', head: true })),
  ]);
  return {
    users: { total, admins, banned, withFactor },
    campaigns: campaigns && campaignNumbers(campaigns),
    seats,
    storageBytes: storage && maps ? storage.reduce((sum, row) => sum + row.text_bytes + row.media_bytes, 0) + maps.reduce((sum, row) => sum + row.bytes, 0) : null,
    logEntries,
  };
}
