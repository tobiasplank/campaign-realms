/**
 * POST/DELETE /api/campaigns/<id>/npcs/<npcId>: saves an NPC's sealed sections
 * and grants, or deletes the NPC (DM roles).
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../../../../../lib/http';
import { hasOnly, isObject, objectWith } from '../../../../../lib/validate';
import { parseSectionEnvelope } from '../../../../../lib/crypto/characterSections';
import { base64ToBytea, envelopeToSectionColumns, isWrappedKey, MAX_SECTION_BODY_BYTES, toCharacterSection, toCharacterStatus } from '../../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../../lib/characters/server';
import { toNpcCombat, toNpcRecipientKind } from '../../../../../lib/npcs/wire';

/**
 * One NPC (plan 20261211_plan_phaseP2e_npcs). RLS and the NPC functions
 * decide who may do what; the route checks shape and size.
 *
 * POST `{ action }`:
 * - `section`  next revision of a section; the first revision brings the
 *              section key wrapped for the DM key (`dmWrappedKey`, `dmKeyVersion`).
 * - `grants`   grants of the current key version (campaign, DM key, controller).
 * - `reveal`   reveal to the members or hide again.
 * - `controller` assign to a member (or nobody), optionally with play permission.
 * - `combat`   kind of combat sheet.
 * - `status`   draft or complete.
 * DELETE removes the NPC.
 */
const MAX_GRANTS = 16;

async function npcOf(supabase: Awaited<ReturnType<typeof characterRequest>>, campaignId: string, npcId: string) {
  if (supabase instanceof Response) return null;
  const { data } = await supabase.supabase.from('characters').select('id, key_version, campaign_id').eq('id', npcId).eq('kind', 'npc').maybeSingle();
  return data && data.campaign_id === campaignId ? data : null;
}

/** The keys each action of the body may carry besides `action` ([SEC-3]: anything else is rejected) */
const ACTION_KEYS = new Map<string, readonly string[]>([
  ['section', ['section', 'envelope', 'dmWrappedKey', 'dmKeyVersion']],
  ['grants', ['grants']],
  ['reveal', ['revealed']],
  ['controller', ['userId', 'canPlay']],
  ['combat', ['combat']],
  ['status', ['status']],
]);

export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale } = request;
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
      const columns = envelopeToSectionColumns(envelope);
      if (envelope.revision === 1) {
        if (!isWrappedKey(value.dmWrappedKey) || !Number.isInteger(value.dmKeyVersion)) return errorResponse('invalidEnvelope', 400, locale);
        // A grant left over from a failed first save is replaced
        const { error: staleGrantError } = await supabase
          .from('character_key_grants')
          .delete()
          .eq('character_id', npcId)
          .eq('section', section)
          .eq('key_version', envelope.keyVersion)
          .eq('recipient_kind', 'campaign_gm');
        if (staleGrantError) return characterWriteError(staleGrantError, locale);
        const { error: grantError } = await supabase.from('character_key_grants').insert({
          character_id: npcId,
          owner_id: userId,
          section,
          key_version: envelope.keyVersion,
          recipient_kind: 'campaign_gm',
          recipient_id: campaignId,
          campaign_key_version: value.dmKeyVersion as number,
          wrapped_key: base64ToBytea(value.dmWrappedKey),
        });
        if (grantError) return characterWriteError(grantError, locale);
        const { error } = await supabase.from('character_sections').insert({ character_id: npcId, owner_id: userId, section, ...columns });
        if (error) return characterWriteError(error, locale);
        return json({ success: true, revision: 1 });
      }
      const { data, error } = await supabase
        .from('character_sections')
        .update(columns)
        .eq('character_id', npcId)
        .eq('section', section)
        .eq('revision', envelope.revision - 1)
        .select('revision');
      if (error) return characterWriteError(error, locale);
      if (!data?.length) return errorResponse('revisionConflict', 409, locale);
      return json({ success: true, revision: envelope.revision });
    }

    case 'grants': {
      if (!Array.isArray(value.grants) || value.grants.length === 0 || value.grants.length > MAX_GRANTS) return errorResponse('invalidRequest', 400, locale);
      const { data: settings } = await supabase.from('campaign_npcs').select('controller_id').eq('character_id', npcId).maybeSingle();
      const rows = [];
      for (const entry of value.grants) {
        const raw = objectWith(entry, ['section', 'recipientKind', 'campaignKeyVersion', 'wrappedKey']);
        if (!raw) return errorResponse('invalidRequest', 400, locale);
        const section = toCharacterSection(raw.section);
        const recipientKind = toNpcRecipientKind(raw.recipientKind);
        if (!section || !recipientKind || !isWrappedKey(raw.wrappedKey)) return errorResponse('invalidRequest', 400, locale);
        const controller = recipientKind === 'controller';
        if (controller ? !settings?.controller_id : !Number.isInteger(raw.campaignKeyVersion)) return errorResponse('invalidRequest', 400, locale);
        rows.push({
          character_id: npcId,
          owner_id: userId,
          section,
          key_version: npc.key_version,
          recipient_kind: recipientKind,
          recipient_id: controller ? (settings?.controller_id as string) : campaignId,
          campaign_key_version: controller ? null : (raw.campaignKeyVersion as number),
          wrapped_key: base64ToBytea(raw.wrappedKey),
        });
      }
      // Replaced as a whole per section and recipient
      for (const row of rows) {
        const { error: staleGrantError } = await supabase
          .from('character_key_grants')
          .delete()
          .eq('character_id', npcId)
          .eq('section', row.section)
          .eq('key_version', row.key_version)
          .eq('recipient_kind', row.recipient_kind);
        if (staleGrantError) return characterWriteError(staleGrantError, locale);
      }
      const { error } = await supabase.from('character_key_grants').insert(rows);
      if (error) return characterWriteError(error, locale);
      return json({ success: true });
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
