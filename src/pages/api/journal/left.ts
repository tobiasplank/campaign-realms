/**
 * Private journals of campaigns the caller left (phase J2). They stay
 * readable for 30 days after leaving, then a nightly job deletes them.
 *
 * GET                      -> { journals: [{ campaignId, title, leftAt, entries }] }
 * GET    ?campaign=<uuid>  -> { entries: PrivateJournalRow[] } (ciphertext)
 * DELETE ?campaign=<uuid>  -> deletes the caller's rows of that campaign now
 *
 * RLS limits the rows to their author and to the 30-day window.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../lib/http';
import { UUID } from '../../../lib/characters/server';
import { byteaToBase64 } from '../../../lib/characters/wire';
import type { PrivateJournalRow } from '../campaigns/[id]/journal';

export interface LeftJournalSummary {
  campaignId: string;
  title: string;
  leftAt: string;
  entries: number;
}

export const GET: APIRoute = async ({ locals, url }) => {
  const { data: { user } } = await locals.supabase.auth.getUser();
  if (!user) return json({ success: false, error: locals.t('api.unauthenticated') }, 401);

  const campaignId = url.searchParams.get('campaign');
  if (campaignId === null) {
    const { data, error } = await locals.supabase.rpc('left_private_journals');
    if (error) return json({ success: false, error: locals.t('journal.errors.loadFailed') }, 500);
    const journals: LeftJournalSummary[] = (data ?? []).map((row) => ({ campaignId: row.campaign_id, title: row.title, leftAt: row.left_at, entries: row.entries }));
    return json({ journals });
  }
  if (!UUID.test(campaignId)) return json({ success: false, error: locals.t('journal.errors.invalidRequest') }, 400);

  const { data: rows, error } = await locals.supabase
    .from('campaign_journal_private')
    .select('id, kind, revision, iv, ciphertext, created_at, updated_at')
    .eq('campaign_id', campaignId)
    .eq('user_id', user.id)
    .eq('kind', 'entry')
    .not('left_at', 'is', null)
    .order('created_at', { ascending: true });
  if (error) return json({ success: false, error: locals.t('journal.errors.loadFailed') }, 500);

  const entries: PrivateJournalRow[] = [];
  for (const row of rows ?? []) {
    const iv = byteaToBase64(row.iv);
    const ciphertext = byteaToBase64(row.ciphertext);
    if (!iv || !ciphertext || row.kind !== 'entry') continue;
    entries.push({ id: row.id, kind: row.kind, revision: row.revision, iv, ciphertext, createdAt: row.created_at, updatedAt: row.updated_at });
  }
  return json({ entries });
};

export const DELETE: APIRoute = async ({ locals, url }) => {
  const { data: { user } } = await locals.supabase.auth.getUser();
  if (!user) return json({ success: false, error: locals.t('api.unauthenticated') }, 401);
  const campaignId = url.searchParams.get('campaign');
  if (!campaignId || !UUID.test(campaignId)) return json({ success: false, error: locals.t('journal.errors.invalidRequest') }, 400);

  const { error } = await locals.supabase
    .from('campaign_journal_private')
    .delete()
    .eq('campaign_id', campaignId)
    .eq('user_id', user.id)
    .not('left_at', 'is', null);
  if (error) return json({ success: false, error: locals.t('journal.errors.saveFailed') }, 500);
  return json({ success: true });
};
