/**
 * Server-side helpers for characters: API route preamble, error mapping and
 * loading characters for pages. Everything here handles ciphertext only;
 * decryption happens in the browser (plan section 6).
 */
import type { APIContext, AstroGlobal } from 'astro';
import { t, resolveLocale, type Locale } from '../../i18n';
import { json } from '../http';
import { createSupabaseServerClient } from '../supabase';
import { limitErrorResponse } from '../storage/media';
import type { CharacterSectionName } from '../crypto/characterSections';
import { sectionRowToEnvelope, toCharacterSection, toCharacterStatus, byteaToBase64, type CharacterRecord } from './wire';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

export interface CharacterRequest {
  supabase: ServerClient;
  userId: string;
  locale: Locale;
}

/** Signed-in, non-admin user, or the response to send instead */
export async function characterRequest(context: APIContext): Promise<CharacterRequest | Response> {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: t('characters.errors.signInRequired', {}, locale) }, 401);
  if (context.locals.user?.isAdmin) return json({ success: false, error: t('characters.errors.adminsCannotPlay', {}, locale) }, 403);
  return { supabase, userId: user.id, locale };
}

export const errorResponse = (key: string, status: number, locale: Locale): Response =>
  json({ success: false, error: t(`characters.errors.${key}`, {}, locale) }, status);

/** Reasons the campaign functions (assign, rekey, release) report in `detail` */
const CAMPAIGN_ERROR_DETAILS: Record<string, [key: string, status: number]> = {
  already_assigned: ['alreadyAssigned', 409],
  not_complete: ['notComplete', 400],
  rekey_required: ['rekeyRequired', 409],
  campaign_inactive: ['campaignInactive', 409],
  campaign_keys_missing: ['campaignKeysMissing', 409],
  key_version_conflict: ['keyVersionConflict', 409],
  grants_missing: ['invalidRequest', 400],
  sections_incomplete: ['sectionsIncomplete', 409],
  not_assigned: ['notAssigned', 409],
};

/** Maps database errors of character writes to HTTP responses */
export function characterWriteError(
  error: { code?: string | null; message?: string | null; details?: string | null },
  locale: Locale,
): Response {
  const limit = limitErrorResponse(error, locale);
  if (limit) return limit;
  const known = error.details ? CAMPAIGN_ERROR_DETAILS[error.details] : undefined;
  if (known) return errorResponse(known[0], known[1], locale);
  if (error.code === '40001') return errorResponse('revisionConflict', 409, locale);
  if (error.code === '42501') return errorResponse('forbidden', 403, locale);
  if (error.code === '23505') return errorResponse('revisionConflict', 409, locale);
  if (error.code === '23514' || error.code === '23503' || error.code === '22P02') return errorResponse('invalidRequest', 400, locale);
  console.error('[characters] Write failed:', error.code, error.message);
  return errorResponse('saveFailed', 500, locale);
}

const CHARACTER_COLUMNS = 'id, public_id, status, key_version, campaign_id, rekey_required, updated_at';

/**
 * The user's own characters with the requested sections and the owner
 * grants of their current key version. Rows that fail the strict envelope
 * check are left out (shown as damaged by the browser).
 */
export async function loadOwnCharacters(
  supabase: ServerClient,
  userId: string,
  options: { sections: readonly CharacterSectionName[]; publicId?: string },
): Promise<CharacterRecord[]> {
  let query = supabase.from('characters').select(CHARACTER_COLUMNS).eq('owner_id', userId).order('updated_at', { ascending: false });
  if (options.publicId) query = query.eq('public_id', options.publicId);
  const { data: characters, error } = await query;
  if (error || !characters?.length) return [];

  const ids = characters.map((character) => character.id);
  const [{ data: sections }, { data: grants }] = await Promise.all([
    supabase
      .from('character_sections')
      .select('character_id, section, key_version, revision, iv, ciphertext, owner_signature')
      .in('character_id', ids)
      .in('section', [...options.sections]),
    supabase
      .from('character_key_grants')
      .select('character_id, section, key_version, wrapped_key')
      .in('character_id', ids)
      .in('section', [...options.sections])
      .eq('recipient_kind', 'owner')
      .eq('recipient_id', userId),
  ]);

  return characters.flatMap((character) => {
    const status = toCharacterStatus(character.status);
    if (!status) return [];
    const record: CharacterRecord = {
      id: character.id,
      publicId: character.public_id,
      status,
      keyVersion: character.key_version,
      campaignId: character.campaign_id,
      rekeyRequired: character.rekey_required,
      updatedAt: character.updated_at,
      sections: {},
    };
    for (const row of sections ?? []) {
      const section = toCharacterSection(row.section);
      if (row.character_id !== character.id || !section) continue;
      const envelope = sectionRowToEnvelope(row);
      if (!envelope) continue;
      const grant = (grants ?? []).find(
        (candidate) =>
          candidate.character_id === character.id && candidate.section === section && candidate.key_version === row.key_version,
      );
      record.sections[section] = { envelope, wrappedKey: grant ? byteaToBase64(grant.wrapped_key) : null };
    }
    return [record];
  });
}

/** Number of older section versions the owner keeps (for "delete older versions") */
export async function countRevisions(supabase: ServerClient, characterId: string): Promise<number> {
  const { count } = await supabase
    .from('character_section_revisions')
    .select('revision', { count: 'exact', head: true })
    .eq('character_id', characterId);
  return count ?? 0;
}

/** Page preamble: the signed-in user or a redirect */
export async function characterPage(Astro: AstroGlobal): Promise<{ supabase: ServerClient; userId: string } | Response> {
  const supabase = createSupabaseServerClient(Astro);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Astro.redirect('/login?redirect=' + encodeURIComponent(Astro.url.pathname + Astro.url.search));
  if (Astro.locals.user?.isAdmin) return Astro.redirect('/admin');
  return { supabase, userId: user.id };
}
