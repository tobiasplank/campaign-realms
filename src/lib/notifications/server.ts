/**
 * Reads the signed-in user's notifications (phase 13). The rows come
 * through RLS; names and public ids of the referenced campaign, actor and
 * character are looked up with the service client, limited to the ids in
 * the user's own rows. Encrypted names are never involved.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../types/database.types';
import { createSupabaseServiceClient } from '../supabase';
import { isNotificationKind, logSeverityOf, notificationHref, type NotificationItem, type NotificationList } from './model';

const PAGE = 30;

export async function loadNotifications(supabase: SupabaseClient<Database>, userId: string): Promise<NotificationList> {
  const [{ data: rows, error }, { count }] = await Promise.all([
    supabase
      .from('notifications')
      .select('id, kind, campaign_id, actor_id, character_id, subject_key, created_at, read_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(PAGE),
    supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', userId).is('read_at', null),
  ]);
  if (error) throw new Error(error.message);

  const db = createSupabaseServiceClient() ?? supabase;
  const unique = (values: (string | null)[]) => [...new Set(values.filter((value): value is string => Boolean(value)))];
  const campaignIds = unique((rows ?? []).map((row) => row.campaign_id));
  const actorIds = unique((rows ?? []).map((row) => row.actor_id));
  const characterIds = unique((rows ?? []).map((row) => row.character_id));

  const [campaigns, actors, characters, memberships] = await Promise.all([
    campaignIds.length ? db.from('campaigns').select('id, public_id, title').in('id', campaignIds) : { data: [] },
    actorIds.length ? db.from('profiles').select('id, username, display_name').in('id', actorIds) : { data: [] },
    characterIds.length ? db.from('characters').select('id, public_id').in('id', characterIds) : { data: [] },
    campaignIds.length ? db.from('campaign_members').select('campaign_id').eq('user_id', userId).in('campaign_id', campaignIds) : { data: [] },
  ]);
  // Campaigns the user has left are no longer named or linked
  const memberOf = new Set((memberships.data ?? []).map((row) => row.campaign_id));
  const campaignById = new Map((campaigns.data ?? []).filter((row) => memberOf.has(row.id)).map((row) => [row.id, row]));
  const actorById = new Map((actors.data ?? []).map((row) => [row.id, row.display_name || row.username]));
  const characterById = new Map((characters.data ?? []).map((row) => [row.id, row.public_id]));

  const items: NotificationItem[] = [];
  for (const row of rows ?? []) {
    if (!isNotificationKind(row.kind)) continue;
    const campaign = campaignById.get(row.campaign_id) ?? null;
    const logSeverity = row.kind === 'campaign_log' ? logSeverityOf(row.subject_key) : null;
    items.push({
      id: row.id,
      kind: row.kind,
      createdAt: row.created_at,
      read: row.read_at !== null,
      campaignTitle: campaign?.title ?? null,
      actorName: row.actor_id ? (actorById.get(row.actor_id) ?? null) : null,
      href: notificationHref(row.kind, campaign?.public_id ?? null, row.character_id ? (characterById.get(row.character_id) ?? null) : null, logSeverity),
      ...(logSeverity ? { logSeverity } : {}),
    });
  }
  return { items, unread: count ?? 0 };
}
