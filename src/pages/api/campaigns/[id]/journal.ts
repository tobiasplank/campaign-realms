/**
 * Campaign journal (alpha A4): everything that isn't campaign content.
 * Party entries and comments are campaign content (kinds 'journal' and
 * 'journal_comment') and go through /api/campaigns/<id>/content.
 *
 * GET     the caller's private entries (ciphertext), the play sessions, the
 *         journal settings and, for DM roles, how many private entries each
 *         member keeps.
 * PUT     { id, kind, revision, iv, ciphertext } stores a private entry or
 *         the cockpit notes: revision 1 creates the row, every later
 *         revision replaces the one before.
 * DELETE  ?entry=<id> removes one of the caller's private entries.
 * PATCH   { authors } changes who writes party entries (DM roles).
 *
 * RLS limits private entries to their author; the database checks the
 * revision chain, size tiers, quotas and the rate limit.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { UUID } from '../../../../lib/characters/server';
import { base64ByteLength, base64ToBytea, byteaToBase64, readJsonBody } from '../../../../lib/characters/wire';
import { contentRequest } from '../../../../lib/campaignContent/server';
import { limitErrorResponse } from '../../../../lib/storage/media';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { isCampaignDm } from '../../../../lib/rbac';
import { CIPHERTEXT_TIERS } from '../../../../lib/crypto/padding';
import { JOURNAL_AUTHOR_MODES, parseJournalSettings, type JournalAuthorMode } from '../../../../lib/journal/entry';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import type { Json } from '../../../../types/database.types';
import { type Locale, translate } from '../../../../i18n';

const MAX_BODY_BYTES = 400_000;

const journalError = (key: string, status: number, locale: Locale): Response => json({ success: false, error: translate(locale, `journal.errors.${key}`) }, status);

export type PrivateJournalKind = 'entry' | 'notes';

export interface PrivateJournalRow {
  id: string;
  kind: PrivateJournalKind;
  revision: number;
  iv: string;
  ciphertext: string;
  createdAt: string;
  updatedAt: string;
}

export interface JournalSessionRow {
  id: string;
  startedAt: string;
  endedAt: string | null;
}

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;

  const [{ data: member }, { data: campaign }, { data: rows, error }, { data: sessions }] = await Promise.all([
    supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle(),
    supabase.from('campaigns').select('module_settings').eq('id', campaignId).maybeSingle(),
    supabase
      .from('campaign_journal_private')
      .select('id, kind, revision, iv, ciphertext, created_at, updated_at')
      .eq('campaign_id', campaignId)
      .eq('user_id', userId)
      .order('updated_at', { ascending: false }),
    supabase.from('campaign_sessions').select('id, started_at, ended_at').eq('campaign_id', campaignId).order('started_at', { ascending: false }).limit(200),
  ]);
  if (!member || !campaign) return journalError('notFound', 404, locale);
  if (error) return journalError('loadFailed', 500, locale);

  const entries: PrivateJournalRow[] = [];
  for (const row of rows ?? []) {
    const iv = byteaToBase64(row.iv);
    const ciphertext = byteaToBase64(row.ciphertext);
    if (!iv || !ciphertext || (row.kind !== 'entry' && row.kind !== 'notes')) continue;
    entries.push({ id: row.id, kind: row.kind, revision: row.revision, iv, ciphertext, createdAt: row.created_at, updatedAt: row.updated_at });
  }

  let counts: Record<string, number> | null = null;
  if (isCampaignDm(toCampaignRole(member.role))) {
    const { data } = await supabase.rpc('journal_private_counts', { p_campaign_id: campaignId });
    counts = Object.fromEntries((data ?? []).map((row) => [row.user_id, row.entries]));
  }

  return json({
    success: true,
    entries,
    counts,
    sessions: (sessions ?? []).map((session): JournalSessionRow => ({ id: session.id, startedAt: session.started_at, endedAt: session.ended_at })),
    settings: parseJournalSettings(campaign.module_settings),
  });
};

const isTier = (value: unknown) => {
  const size = base64ByteLength(value, CIPHERTEXT_TIERS[CIPHERTEXT_TIERS.length - 1]);
  return size !== null && (CIPHERTEXT_TIERS as readonly number[]).includes(size);
};

export const PUT: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;

  const body = await readJsonBody(context.request, MAX_BODY_BYTES);
  if (!body.ok) return journalError('invalidRequest', body.status, locale);
  const value = body.value as Record<string, unknown> | null;
  const id = value?.id;
  const revision = value?.revision;
  if (typeof id !== 'string' || !UUID.test(id) || typeof revision !== 'number' || !Number.isInteger(revision) || revision < 1) {
    return journalError('invalidRequest', 400, locale);
  }
  if (base64ByteLength(value?.iv, 12) !== 12 || !isTier(value?.ciphertext)) return journalError('invalidRequest', 400, locale);
  const kind = value?.kind;
  if (kind !== 'entry' && kind !== 'notes') return journalError('invalidRequest', 400, locale);
  const iv = base64ToBytea(value?.iv as string);
  const ciphertext = base64ToBytea(value?.ciphertext as string);

  if (revision === 1) {
    const { error } = await supabase.from('campaign_journal_private').insert({ id, campaign_id: campaignId, kind, revision, iv, ciphertext });
    if (error) return writeError(error, locale);
    return json({ success: true, revision });
  }

  const { data, error } = await supabase
    .from('campaign_journal_private')
    .update({ revision, iv, ciphertext })
    .eq('id', id)
    .eq('campaign_id', campaignId)
    .eq('kind', kind)
    .eq('revision', revision - 1)
    .select('id');
  if (error) return writeError(error, locale);
  if (!data?.length) return journalError('revisionConflict', 409, locale);
  return json({ success: true, revision });
};

export const DELETE: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const id = context.url.searchParams.get('entry') ?? '';
  if (!UUID.test(id)) return journalError('invalidRequest', 400, locale);

  const { data, error } = await supabase.from('campaign_journal_private').delete().eq('id', id).eq('campaign_id', campaignId).select('id');
  if (error) return writeError(error, locale);
  if (!data?.length) return journalError('notFound', 404, locale);
  return json({ success: true });
};

export const PATCH: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;

  const body = await readJsonBody(context.request, 1000);
  if (!body.ok) return journalError('invalidRequest', body.status, locale);
  const authors = (body.value as Record<string, unknown> | null)?.authors;
  if (!(JOURNAL_AUTHOR_MODES as readonly unknown[]).includes(authors)) return journalError('invalidRequest', 400, locale);

  const { data: member } = await supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle();
  if (!isCampaignDm(toCampaignRole(member?.role))) return journalError('forbidden', 403, locale);

  // Campaign rows are written by the platform; the role check above decides
  const admin = createSupabaseServiceClient();
  if (!admin) return journalError('saveFailed', 500, locale);
  const { data: campaign } = await admin.from('campaigns').select('module_settings').eq('id', campaignId).maybeSingle();
  if (!campaign) return journalError('notFound', 404, locale);
  const current = campaign.module_settings && typeof campaign.module_settings === 'object' && !Array.isArray(campaign.module_settings) ? campaign.module_settings : {};
  const settings: { [key: string]: Json | undefined } = { ...current, journal: { authors: authors as JournalAuthorMode } };
  const { error } = await admin.from('campaigns').update({ module_settings: settings }).eq('id', campaignId);
  if (error) {
    console.error('[journal] Saving the settings failed:', error.code, error.message);
    return journalError('saveFailed', 500, locale);
  }
  return json({ success: true, settings: parseJournalSettings(settings) });
};

function writeError(error: { code?: string | null; message?: string | null; details?: string | null }, locale: Locale): Response {
  const limit = limitErrorResponse(error, locale);
  if (limit) return limit;
  if (error.code === '40001' || error.code === '23505' || error.details === 'revision_conflict') return journalError('revisionConflict', 409, locale);
  if (error.code === '42501') return journalError('forbidden', 403, locale);
  if (['23514', '23503', '22023', '22P02'].includes(error.code ?? '')) return journalError('invalidRequest', 400, locale);
  console.error('[journal] Write failed:', error.code, error.message);
  return journalError('saveFailed', 500, locale);
}
