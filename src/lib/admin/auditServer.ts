/**
 * Pages of the admin log for the browser (redesign, stage 11): newest first,
 * already in words of the reader's language (auditText.ts), without the stored
 * addresses. The next page starts behind the last row by its time and id, so
 * entries that arrive meanwhile move nothing.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Locale, Translator } from '../../i18n';
import type { Database } from '../../types/database.types';
import { logApiError } from '../api/errors';
import { idChunks } from '../api/paging';
import { ONLINE_NOTES, RELEASE_PROPOSALS } from '../releases/catalog';
import { parseNoteContent } from '../releases/notes';
import { localize, toContentKind } from '../srd/content';
import { loadSrdIndex, loadSrdLanguageNames } from '../srd/load';
import { isObject, isUuid } from '../validate';
import { auditText, type AuditFilter, type AuditNames, type AuditText } from './auditText';

type Db = SupabaseClient<Database>;

export interface AuditEntry extends AuditText {
  id: string;
  at: string;
  admin: string;
}

export interface AuditPage {
  entries: AuditEntry[];
  /** Where the next page starts; null at the end */
  next: string | null;
}

export const AUDIT_ROWS = 50;

export interface AuditCursor {
  at: string;
  id: string;
}

/** `<time>_<id>` of the last row shown; null for anything else */
export function parseAuditCursor(value: string): AuditCursor | null {
  const cut = value.lastIndexOf('_');
  const [at, id] = [value.slice(0, cut), value.slice(cut + 1)];
  return cut > 0 && /^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})$/.test(at) && !Number.isNaN(Date.parse(at)) && isUuid(id) ? { at, id } : null;
}

type Row = Pick<Database['public']['Tables']['admin_audit_logs']['Row'], 'id' | 'admin_id' | 'action' | 'metadata' | 'created_at'>;

/** Reads only the names these rows point to; without them an entry shows the code of the thing */
async function namesFor(db: Db, rows: readonly Row[], locale: Locale): Promise<AuditNames> {
  const metadata = rows.map((row) => (isObject(row.metadata) ? row.metadata : {}));
  const kinds = [...new Set(metadata.flatMap(({ kind }) => (typeof kind === 'string' ? (toContentKind(kind) ?? []) : [])))];
  const notes = [...new Set(metadata.flatMap(({ note }) => (typeof note === 'string' ? [note] : [])))];
  const [index, languages, titles] = await Promise.all([
    kinds.length > 0 ? loadSrdIndex(db, locale, kinds) : [],
    kinds.includes('language') ? loadSrdLanguageNames(db, locale) : [],
    noteTitles(db, notes, locale),
  ]);
  const srd = new Map<string, string>([...index.map((entry) => [`${entry.kind}:${entry.slug}`, localize(entry.name, locale)] as const), ...languages.map((entry) => [`language:${entry.slug}`, localize(entry.name, locale)] as const)]);
  return { srd: (kind, slug) => srd.get(`${kind}:${slug}`) ?? null, note: (id) => titles.get(id) ?? null };
}

async function noteTitles(db: Db, ids: readonly string[], locale: Locale): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  for (const id of ids) {
    const title = RELEASE_PROPOSALS.get(id)?.title[locale] ?? ONLINE_NOTES.get(id)?.slides[0]?.title[locale];
    if (title) titles.set(id, title);
  }
  for (const chunk of idChunks(ids)) {
    const { data, error } = await db.from('release_notes').select('id, draft, published').in('id', chunk);
    if (error) logApiError('admin', 'Loading the titles of notes failed', error);
    for (const row of data ?? []) {
      const title = (parseNoteContent(row.draft, { draft: true }) ?? parseNoteContent(row.published))?.title[locale];
      if (title) titles.set(row.id, title);
    }
  }
  return titles;
}

/** One page of the log; null when it could not be read */
export async function loadAuditPage(db: Db, { filter, before, limit = AUDIT_ROWS }: { filter: AuditFilter; before: AuditCursor | null; limit?: number }, t: Translator, locale: Locale): Promise<AuditPage | null> {
  let query = db.from('admin_audit_logs').select('id, admin_id, action, metadata, created_at').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit + 1);
  // Changes of SRD entries count as the system's: they hold for every campaign
  if (filter !== 'all') query = filter === 'system' ? query.in('target_type', ['system', 'srd']) : query.eq('target_type', filter);
  if (before) query = query.or(`created_at.lt."${before.at}",and(created_at.eq."${before.at}",id.lt.${before.id})`);
  const { data, error } = await query;
  if (error) {
    logApiError('admin', 'Loading the log failed', error);
    return null;
  }
  const rows = data.slice(0, limit);
  const last = rows.at(-1);
  const admins = new Map<string, string>();
  for (const chunk of idChunks([...new Set(rows.flatMap((row) => row.admin_id ?? []))])) {
    const { data: found, error: failed } = await db.from('profiles').select('id, username, display_name').in('id', chunk);
    if (failed) logApiError('admin', 'Loading the names of the log failed', failed);
    for (const profile of found ?? []) admins.set(profile.id, profile.display_name || profile.username);
  }
  const names = await namesFor(db, rows, locale);
  return {
    entries: rows.map((row) => ({ id: row.id, at: row.created_at, admin: admins.get(row.admin_id ?? '') || t('api.admin.systemAdmin'), ...auditText(row, names, t, locale) })),
    next: data.length > limit && last ? `${last.created_at}_${last.id}` : null,
  };
}
