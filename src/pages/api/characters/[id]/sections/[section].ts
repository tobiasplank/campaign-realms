/**
 * GET/PUT /api/characters/<id>/sections/<section>: one own section when it is
 * newer than the one the page holds, and saving a sealed section with
 * revision check, grants and the campaign log entry.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../../lib/http';
import { parseSectionEnvelope } from '../../../../../lib/crypto/characterSections';
import { base64ToBytea, byteaToBase64, envelopeToSectionColumns, isWrappedKey, MAX_SECTION_BODY_BYTES, sectionRowToEnvelope, toCharacterSection, type StoredSection } from '../../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID, type CharacterRequest } from '../../../../../lib/characters/server';

/**
 * Stores a new revision of a section (plan section 6.6).
 * Body: `{ envelope, wrappedKey? }`
 * - `envelope`: `{ v: 1, iv, ct, sig, keyVersion, revision }`, strictly checked.
 * - `wrappedKey`: the section key wrapped for the owner; required for the
 *   first revision, ignored afterwards.
 *
 * The database enforces ownership (RLS), the key version, `revision = old
 * + 1`, size tiers, quotas and the rate limit. The route only checks shape
 * and size, and answers 409 when another tab saved in between.
 *
 * For a character in a campaign, the answer names the log entry the save
 * wrote (`logId`), so the owner's client can add details
 * (src/lib/campaign/logs.ts, enrichLog).
 */
const LOG_EVENTS: Partial<Record<string, string>> = {
  sheet: 'character.sheet_changed',
  story: 'character.story_changed',
  card: 'character.card_changed',
};

/** The caller's latest log entry for this save; null outside a campaign */
async function savedLogId(supabase: CharacterRequest['supabase'], userId: string, characterId: string, section: string): Promise<string | null> {
  const event = LOG_EVENTS[section];
  if (!event) return null;
  const { data } = await supabase
    .from('campaign_logs')
    .select('id')
    .eq('character_id', characterId)
    .eq('actor_id', userId)
    .eq('event', event)
    .gt('created_at', new Date(Date.now() - 60_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

export const PUT: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale } = request;

  const characterId = context.params.id ?? '';
  const section = toCharacterSection(context.params.section);
  if (!UUID.test(characterId) || !section) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonObject(context.request, ['envelope', 'wrappedKey'], MAX_SECTION_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { envelope: rawEnvelope, wrappedKey } = body.value;
  const envelope = parseSectionEnvelope(rawEnvelope);
  if (!envelope) return errorResponse('invalidEnvelope', 400, locale);

  const columns = envelopeToSectionColumns(envelope);

  if (envelope.revision === 1) {
    if (!isWrappedKey(wrappedKey)) return errorResponse('invalidEnvelope', 400, locale);

    const { data: existing, error: existingError } = await supabase
      .from('character_sections')
      .select('revision')
      .eq('character_id', characterId)
      .eq('section', section)
      .maybeSingle();
    // Without this answer nothing may be replaced below
    if (existingError) return characterWriteError(existingError, locale);
    if (existing) return errorResponse('revisionConflict', 409, locale);

    // A grant left over from a failed first save is replaced.
    const { error: staleGrantError } = await supabase
      .from('character_key_grants')
      .delete()
      .eq('character_id', characterId)
      .eq('section', section)
      .eq('key_version', envelope.keyVersion)
      .eq('recipient_kind', 'owner');
    if (staleGrantError) return characterWriteError(staleGrantError, locale);

    const { error: grantError } = await supabase.from('character_key_grants').insert({
      character_id: characterId,
      owner_id: userId,
      section,
      key_version: envelope.keyVersion,
      recipient_kind: 'owner',
      recipient_id: userId,
      wrapped_key: base64ToBytea(wrappedKey),
    });
    if (grantError) return characterWriteError(grantError, locale);

    const { error } = await supabase
      .from('character_sections')
      .insert({ character_id: characterId, owner_id: userId, section, ...columns });
    if (error) return characterWriteError(error, locale);
    return json({ success: true, revision: envelope.revision, logId: await savedLogId(supabase, userId, characterId, section) });
  }

  const { data, error } = await supabase
    .from('character_sections')
    .update(columns)
    .eq('character_id', characterId)
    .eq('section', section)
    .eq('revision', envelope.revision - 1)
    .select('revision');
  if (error) return characterWriteError(error, locale);
  if (!data?.length) return errorResponse('revisionConflict', 409, locale);
  return json({ success: true, revision: envelope.revision, logId: await savedLogId(supabase, userId, characterId, section) });
};

/**
 * The caller's own section as stored now. Query: `keyVersion` and `revision`
 * the page holds; `stored` is null when these are still the newest, so asking
 * costs next to nothing.
 */
export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale } = request;

  const characterId = context.params.id ?? '';
  const section = toCharacterSection(context.params.section);
  const [keyVersion, revision] = ['keyVersion', 'revision'].map((name) => context.url.searchParams.get(name) ?? '');
  if (!UUID.test(characterId) || !section || !/^\d{1,15}$/.test(keyVersion) || !/^\d{1,15}$/.test(revision)) return errorResponse('invalidRequest', 400, locale);

  const { data: held, error: heldError } = await supabase
    .from('character_sections')
    .select('key_version, revision')
    .eq('character_id', characterId)
    .eq('owner_id', userId)
    .eq('section', section)
    .maybeSingle();
  if (heldError) return characterWriteError(heldError, locale);
  if (!held) return errorResponse('notFound', 404, locale);
  if (held.key_version === Number(keyVersion) && held.revision === Number(revision)) return json({ success: true, stored: null });

  const { data: row, error } = await supabase
    .from('character_sections')
    .select('section, key_version, revision, iv, ciphertext, owner_signature')
    .eq('character_id', characterId)
    .eq('owner_id', userId)
    .eq('section', section)
    .maybeSingle();
  if (error) return characterWriteError(error, locale);
  const envelope = row && sectionRowToEnvelope(row);
  if (!row || !envelope) return errorResponse('notFound', 404, locale);
  const { data: grant, error: grantError } = await supabase
    .from('character_key_grants')
    .select('wrapped_key')
    .eq('character_id', characterId)
    .eq('owner_id', userId)
    .eq('section', section)
    .eq('key_version', row.key_version)
    .eq('recipient_kind', 'owner')
    .eq('recipient_id', userId)
    .maybeSingle();
  if (grantError) return characterWriteError(grantError, locale);
  return json({ success: true, stored: { envelope, wrappedKey: grant ? byteaToBase64(grant.wrapped_key) : null } satisfies StoredSection });
};
