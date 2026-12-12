/**
 * Write rights for wiki entries (phase P4c).
 *
 * GET  the editors of every entry: { editors: [{ contentId, characterId?, partyId? }],
 *      editable: [contentId] } (campaign members; ids only, names stay
 *      encrypted). `editable` lists the entries the caller may write as a
 *      player: through an own character or its active party.
 * PUT  { contentId, characters: [...], parties: [...] } replaces the editors
 *      of one entry (DM roles; RLS and the prepare trigger check the ids).
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { UUID } from '../../../../lib/characters/server';
import { readJsonBody } from '../../../../lib/characters/wire';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';
import type { WikiEditorRow } from '../../../../lib/wiki/editors';

const MAX_EDITORS = 50;

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;
  const [{ data, error }, { data: own, error: ownError }] = await Promise.all([
    supabase.from('wiki_editors').select('content_id, character_id, party_id').eq('campaign_id', campaignId),
    supabase.from('characters').select('id').eq('campaign_id', campaignId).eq('kind', 'pc').eq('owner_id', userId),
  ]);
  if (error || ownError) return contentError('loadFailed', 500, locale);
  const characters = new Set((own ?? []).map((row) => row.id));
  const { data: memberships, error: membershipError } = characters.size
    ? await supabase.from('campaign_party_members').select('party_id').eq('campaign_id', campaignId).eq('status', 'active').in('character_id', [...characters])
    : { data: [], error: null };
  if (membershipError) return contentError('loadFailed', 500, locale);
  const parties = new Set((memberships ?? []).map((row) => row.party_id));

  const editors: WikiEditorRow[] = (data ?? []).map((row) => ({ contentId: row.content_id, characterId: row.character_id, partyId: row.party_id }));
  const editable = [...new Set(editors.filter((row) => (row.characterId && characters.has(row.characterId)) || (row.partyId && parties.has(row.partyId))).map((row) => row.contentId))];
  return json({ success: true, editors, editable });
};

const ids = (value: unknown): string[] | null =>
  Array.isArray(value) && value.length <= MAX_EDITORS && value.every((item) => typeof item === 'string' && UUID.test(item)) ? [...new Set(value as string[])] : null;

export const PUT: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await readJsonBody(context.request, 16 * 1024);
  if (!body.ok) return contentError('invalidRequest', body.status, locale);
  const raw = body.value as Record<string, unknown> | null;
  const contentId = raw?.contentId;
  const characters = ids(raw?.characters);
  const parties = ids(raw?.parties);
  if (typeof contentId !== 'string' || !UUID.test(contentId) || !characters || !parties || characters.length + parties.length > MAX_EDITORS) {
    return contentError('invalidRequest', 400, locale);
  }

  const { data: existing, error: loadError } = await supabase.from('wiki_editors').select('id, character_id, party_id').eq('campaign_id', campaignId).eq('content_id', contentId);
  if (loadError) return contentError('loadFailed', 500, locale);
  const keep = (row: { character_id: string | null; party_id: string | null }) =>
    row.character_id ? characters.includes(row.character_id) : row.party_id ? parties.includes(row.party_id) : false;
  const drop = (existing ?? []).filter((row) => !keep(row)).map((row) => row.id);
  const add = [
    ...characters.filter((id) => !(existing ?? []).some((row) => row.character_id === id)).map((id) => ({ campaign_id: campaignId, content_id: contentId, character_id: id })),
    ...parties.filter((id) => !(existing ?? []).some((row) => row.party_id === id)).map((id) => ({ campaign_id: campaignId, content_id: contentId, party_id: id })),
  ];

  if (drop.length) {
    const { error } = await supabase.from('wiki_editors').delete().in('id', drop);
    if (error) return contentWriteError(error, locale);
  }
  if (add.length) {
    const { error } = await supabase.from('wiki_editors').insert(add);
    if (error) return contentWriteError(error, locale);
  }
  return json({ success: true });
};
