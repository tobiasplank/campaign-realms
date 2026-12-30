/**
 * POST/DELETE /api/campaigns/<id>/npcs/<npcId>: saves an NPC's sealed sections
 * and grants, or deletes the NPC (DM roles).
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../../../../../lib/http';
import { hasOnly, isInt, isObject, objectWith } from '../../../../../lib/validate';
import { againAfterDeadlock } from '../../../../../lib/api/errors';
import { parseSectionEnvelope } from '../../../../../lib/crypto/characterSections';
import { envelopeToSectionColumns, firstSectionArgs, isWrappedKey, MAX_SECTION_BODY_BYTES, resealArgs, toCharacterSection, toCharacterStatus } from '../../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../../lib/characters/server';
import { isRateLimitError } from '../../../../../lib/storage/quota';
import { toNpcCombat, toNpcRecipientKind } from '../../../../../lib/npcs/wire';

/**
 * One NPC (plan 20261211_plan_phaseP2e_npcs). RLS and the NPC functions
 * decide who may do what; the route checks shape and size.
 *
 * POST `{ action }`:
 * - `section`  next revision of a section; the first revision brings the
 *              section key wrapped for the DM key (`dmWrappedKey`, `dmKeyVersion`).
 *              `leaving`: the page is closing and can't try again, so a save too
 *              soon after the last one waits here.
 * - `grants`   grants of the current key version (campaign, DM key, controller).
 * - `reseal`   next revision of a section under a new key, with all its grants.
 * - `reveal`   reveal to the members or hide again.
 * - `controller` assign to a member (or nobody), optionally with play permission.
 * - `combat`   kind of combat sheet.
 * - `status`   draft or complete.
 * - `storyChecked` a DM role has looked at the story at this revision; the assigned member may read it.
 * DELETE removes the NPC.
 */
const MAX_GRANTS = 16;
/** The database takes one save of a section per second */
const SECTION_SPACE_MS = 1000;

async function npcOf(supabase: Awaited<ReturnType<typeof characterRequest>>, campaignId: string, npcId: string) {
  if (supabase instanceof Response) return null;
  const { data } = await supabase.supabase.from('characters').select('id, key_version, campaign_id').eq('id', npcId).eq('kind', 'npc').maybeSingle();
  return data && data.campaign_id === campaignId ? data : null;
}

/** The keys each action of the body may carry besides `action` ([SEC-3]: anything else is rejected) */
const ACTION_KEYS = new Map<string, readonly string[]>([
  ['section', ['section', 'envelope', 'dmWrappedKey', 'dmKeyVersion', 'leaving']],
  ['grants', ['grants']],
  ['reseal', ['section', 'envelope', 'grants']],
  ['reveal', ['revealed']],
  ['controller', ['userId', 'canPlay']],
  ['combat', ['combat']],
  ['status', ['status']],
  ['storyChecked', ['revision']],
]);

/** The grants of a body as the database functions take them, null when one of them is malformed */
function readGrants(value: unknown) {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_GRANTS) return null;
  const grants = [];
  for (const entry of value) {
    const raw = objectWith(entry, ['section', 'recipientKind', 'campaignKeyVersion', 'wrappedKey']);
    const section = toCharacterSection(raw?.section);
    const recipientKind = toNpcRecipientKind(raw?.recipientKind);
    if (!raw || !section || !recipientKind || !isWrappedKey(raw.wrappedKey)) return null;
    const campaignKeyVersion = recipientKind === 'controller' ? null : raw.campaignKeyVersion;
    if (campaignKeyVersion !== null && (typeof campaignKeyVersion !== 'number' || !Number.isInteger(campaignKeyVersion))) return null;
    grants.push({ section, recipientKind, campaignKeyVersion, wrappedKey: raw.wrappedKey });
  }
  return grants;
}

export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  const npcId = context.params.npcId ?? '';
  if (!UUID.test(campaignId) || !UUID.test(npcId)) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonBody(context.request, MAX_SECTION_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const value = isObject(body.value) ? body.value : null;
  const keys = value && typeof value.action === 'string' ? ACTION_KEYS.get(value.action) : undefined;
  if (!value || !keys || !hasOnly(value, ['action', ...keys])) return errorResponse('invalidRequest', 400, locale);

  const npc = await npcOf(request, campaignId, npcId);
  if (!npc) return errorResponse('notFound', 404, locale);

  switch (value.action) {
    case 'section': {
      const section = toCharacterSection(value.section);
      const envelope = parseSectionEnvelope(value.envelope);
      if (!section || !envelope) return errorResponse('invalidEnvelope', 400, locale);
      if (envelope.revision === 1) {
        if (!isWrappedKey(value.dmWrappedKey) || !Number.isInteger(value.dmKeyVersion)) return errorResponse('invalidEnvelope', 400, locale);
        const first = { ...firstSectionArgs(npcId, section, envelope, value.dmWrappedKey), p_campaign_key_version: value.dmKeyVersion as number };
        const { error } = await againAfterDeadlock(() => supabase.rpc('create_character_section', first));
        if (error) return characterWriteError(error, locale);
        return json({ success: true, revision: 1 });
      }
      if (value.leaving !== undefined && value.leaving !== true) return errorResponse('invalidRequest', 400, locale);
      const save = () => againAfterDeadlock(() =>
        supabase
          .from('character_sections')
          .update(envelopeToSectionColumns(envelope))
          .eq('character_id', npcId)
          .eq('section', section)
          .eq('revision', envelope.revision - 1)
          .select('revision'),
      );
      let { data, error } = await save();
      if (value.leaving && isRateLimitError(error)) {
        await new Promise((resolve) => setTimeout(resolve, SECTION_SPACE_MS));
        ({ data, error } = await save());
      }
      if (error) return characterWriteError(error, locale);
      if (!data?.length) return errorResponse('revisionConflict', 409, locale);
      return json({ success: true, revision: envelope.revision });
    }

    case 'grants': {
      const grants = readGrants(value.grants);
      if (!grants) return errorResponse('invalidRequest', 400, locale);
      // Replaced per section and recipient, all of them or none
      const { error } = await againAfterDeadlock(() => supabase.rpc('replace_npc_grants', { p_character_id: npcId, p_grants: grants }));
      if (error) return characterWriteError(error, locale);
      return json({ success: true });
    }

    case 'reseal': {
      const section = toCharacterSection(value.section);
      const envelope = parseSectionEnvelope(value.envelope);
      const grants = readGrants(value.grants);
      if (!section || !envelope || !grants) return errorResponse('invalidEnvelope', 400, locale);
      const { error } = await againAfterDeadlock(() => supabase.rpc('reseal_npc_section', { ...resealArgs(npcId, section, envelope), p_grants: grants }));
      if (error) return characterWriteError(error, locale);
      return json({ success: true, revision: envelope.revision });
    }

    case 'reveal': {
      if (typeof value.revealed !== 'boolean') return errorResponse('invalidRequest', 400, locale);
      const { error } = await supabase.rpc('set_npc_revealed', { p_character_id: npcId, p_revealed: value.revealed });
      if (error) return characterWriteError(error, locale);
      return json({ success: true });
    }

    case 'controller': {
      const target = value.userId;
      if ((target !== null && (typeof target !== 'string' || !UUID.test(target))) || typeof value.canPlay !== 'boolean') {
        return errorResponse('invalidRequest', 400, locale);
      }
      const { error } = await supabase.rpc('set_npc_controller', { p_character_id: npcId, p_user_id: target as string, p_can_play: value.canPlay });
      if (error) return characterWriteError(error, locale);
      return json({ success: true });
    }

    case 'combat': {
      const combat = toNpcCombat(value.combat);
      if (!combat) return errorResponse('invalidRequest', 400, locale);
      const { error } = await supabase.rpc('set_npc_combat', { p_character_id: npcId, p_combat: combat });
      if (error) return characterWriteError(error, locale);
      return json({ success: true });
    }

    case 'status': {
      const status = toCharacterStatus(value.status);
      if (!status) return errorResponse('invalidRequest', 400, locale);
      const { data, error } = await supabase.from('characters').update({ status }).eq('id', npcId).select('id');
      if (error) return characterWriteError(error, locale);
      if (!data?.length) return errorResponse('forbidden', 403, locale);
      return json({ success: true });
    }

    case 'storyChecked': {
      if (!isInt(value.revision, 0, 2_147_483_647)) return errorResponse('invalidRequest', 400, locale);
      const { error } = await supabase.rpc('confirm_npc_story', { p_character_id: npcId, p_revision: value.revision });
      if (error) return characterWriteError(error, locale);
      return json({ success: true });
    }

    default:
      return errorResponse('invalidRequest', 400, locale);
  }
};

export const DELETE: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  const npcId = context.params.npcId ?? '';
  if (!UUID.test(campaignId) || !UUID.test(npcId)) return errorResponse('invalidRequest', 400, locale);
  const npc = await npcOf(request, campaignId, npcId);
  if (!npc) return errorResponse('notFound', 404, locale);
  const { error } = await supabase.rpc('delete_npc', { p_character_id: npcId });
  if (error) return characterWriteError(error, locale);
  return json({ success: true });
};
