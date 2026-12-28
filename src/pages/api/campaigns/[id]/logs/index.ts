/**
 * Campaign log (plan 20261208_plan_campaign_logs_and_storage.md, phase L2).
 *
 * GET ?severity=&category=&player=&sort=&offset=&after=: a page of entries (RLS:
 * DM roles read all, other members what they did, what is about them or
 * their characters), the display names they name and the caller's own
 * notification level. Details stay encrypted; the browser decrypts them.
 */
import type { APIRoute } from 'astro';
import { logApiError } from '../../../../../lib/api/errors';
import { json } from '../../../../../lib/http';
import { loadPeople, orUnread } from '../../../../../lib/characters/server';
import { contentError, contentRequest } from '../../../../../lib/campaignContent/server';
import {
  isLogCategory,
  isLogEvent,
  isLogNotifyLevel,
  isLogSeverity,
  LOG_MAX_OFFSET,
  LOG_PAGE_SIZE,
  logOrder,
  parseLogAfter,
  parseLogFilter,
  type LogEnvelope,
  type LogPage,
} from '../../../../../lib/campaign/logs';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;
  const filter = parseLogFilter(context.url.searchParams);
  const offset = Number(context.url.searchParams.get('offset') ?? 0);
  if (!Number.isInteger(offset) || offset < 0 || offset > LOG_MAX_OFFSET) return contentError('invalidRequest', 400, locale);
  // Only entries after this time (the dashboard's "since your last visit")
  const afterParam = context.url.searchParams.get('after');
  const after = afterParam === null ? null : parseLogAfter(afterParam);
  if (afterParam !== null && after === null) return contentError('invalidRequest', 400, locale);

  const { data: member, error: memberError } = await supabase
    .from('campaign_members')
    .select('log_notify_level')
    .eq('campaign_id', campaignId)
    .eq('user_id', userId)
    .maybeSingle();
  if (memberError) {
    logApiError('logs', 'Loading the member failed', memberError);
    return contentError('loadFailed', 500, locale);
  }
  if (!member) return contentError('notFound', 404, locale);

  let query = supabase
    .from('campaign_logs')
    .select('id, actor_id, subject_user_id, character_id, content_id, encounter_id, category, severity, event, created_at, key_version, iv, encrypted_details')
    .eq('campaign_id', campaignId);
  if (filter.severities.length > 0) query = query.in('severity', filter.severities);
  if (filter.categories.length > 0) query = query.in('category', filter.categories);
  if (after) query = query.gt('created_at', after);
  if (filter.player) {
    // What the member did, what is about them and about their characters in the campaign
    const { data: owned, error: ownedError } = await supabase.from('characters').select('id').eq('campaign_id', campaignId).eq('owner_id', filter.player);
    if (ownedError) {
      logApiError('logs', 'Loading the characters failed', ownedError);
      return contentError('loadFailed', 500, locale);
    }
    const characters = (owned ?? []).map((row) => row.id);
    const conditions = [`actor_id.eq.${filter.player}`, `subject_user_id.eq.${filter.player}`];
    if (characters.length > 0) conditions.push(`character_id.in.(${characters.join(',')})`);
    query = query.or(conditions.join(','));
  }
  for (const { column, ascending } of logOrder(filter.sort)) query = query.order(column, { ascending });
  query = query.order('id', { ascending: filter.sort === 'oldest' });
  // One more than a page tells whether another page follows
  const { data, error } = await query.range(offset, offset + LOG_PAGE_SIZE);
  if (error) {
    console.error('[logs] Loading failed:', error.code);
    return contentError('loadFailed', 500, locale);
  }

  const rows = data ?? [];
  const entries: LogEnvelope[] = [];
  for (const row of rows.slice(0, LOG_PAGE_SIZE)) {
    if (!isLogCategory(row.category) || !isLogSeverity(row.severity) || !isLogEvent(row.event)) continue;
    entries.push({
      id: row.id,
      actorId: row.actor_id,
      subjectUserId: row.subject_user_id,
      characterId: row.character_id,
      contentId: row.content_id,
      encounterId: row.encounter_id,
      category: row.category,
      severity: row.severity,
      event: row.event,
      createdAt: row.created_at,
      keyVersion: row.key_version,
      iv: row.iv,
      ciphertext: row.encrypted_details,
    });
  }
  const ids = entries.flatMap((entry) => [entry.actorId, entry.subjectUserId]).filter((id): id is string => id !== null);
  // Without names the entries still come; the page then says "someone"
  const people = await orUnread(loadPeople(supabase, ids));
  const page: LogPage = {
    entries,
    people: Object.fromEntries([...(people ?? [])].map(([id, person]) => [id, person.name])),
    hasMore: rows.length > LOG_PAGE_SIZE,
    notifyLevel: isLogNotifyLevel(member.log_notify_level) ? member.log_notify_level : 'error',
  };
  return json({ success: true, ...page });
};
