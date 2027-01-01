/**
 * Server side of NPC characters: loads the NPCs of a campaign the caller may
 * see (RLS: DM roles all; members revealed ones, their own and those that
 * share a party with them) with the sections and grants the caller may use.
 * All of it or an error (`CharactersUnreadError`): the browser gives an NPC's
 * keys to the members in this list, and books fights to the NPCs in it, so a
 * part that is missing must never look like "there is none".
 */
import { originKey } from '../closing/origins';
import { createSupabaseServerClient } from '../supabase';
import { byteaToBase64, sectionRowToEnvelope, toCharacterStatus } from '../characters/wire';
import { toCharacterSection } from '../characters/wire';
import { CharactersUnreadError, loadPeople, noteUnread, originsOf } from '../characters/server';
import { logApiError } from '../api/errors';
import { allPages, idChunks } from '../api/paging';
import { toNpcCombat, toNpcRecipientKind, type NpcCombat, type NpcGrantKey, type NpcListResponse, type NpcRecord } from './wire';
import { isObject } from '../validate';
import { isCampaignDm } from '../rbac';
import { toCampaignRole } from '../campaign/roles';

interface NpcSettingsRow {
  revealed: boolean;
  controller_id: string | null;
  controller_can_play: boolean;
  combat: unknown;
  updated_at: string;
}

/** The embedded `campaign_npcs` row; null when malformed */
function parseNpcSettingsRow(value: unknown): NpcSettingsRow | null {
  if (!isObject(value)) return null;
  const { revealed, controller_id: controllerId, controller_can_play: canPlay, combat, updated_at: updatedAt } = value;
  if (typeof revealed !== 'boolean' || typeof canPlay !== 'boolean' || typeof updatedAt !== 'string') return null;
  if (controllerId !== null && typeof controllerId !== 'string') return null;
  return { revealed, controller_id: controllerId, controller_can_play: canPlay, combat, updated_at: updatedAt };
}

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

/** Every row of a list; a failed page (logged by `allPages`) fails the whole load */
async function all<T>(page: Parameters<typeof allPages<T>>[1]): Promise<T[]> {
  const rows = await allPages('npcs', page);
  if (!rows) throw new CharactersUnreadError();
  return rows;
}

/** Which values an NPC the caller may see has; null when there is none */
export async function npcCombatOf(supabase: ServerClient, campaignId: string, publicId: string): Promise<NpcCombat | null> {
  const { data, error } = await supabase.from('characters').select('npc:campaign_npcs!inner(combat)').eq('campaign_id', campaignId).eq('kind', 'npc').eq('public_id', publicId).maybeSingle();
  if (error) logApiError('npcs', 'Reading the kind of values failed', error);
  // One-to-one: PostgREST returns an object, the generated types an array
  const embedded: unknown = data?.npc;
  const row: unknown = Array.isArray(embedded) ? embedded[0] : embedded;
  return isObject(row) ? toNpcCombat(row.combat) : null;
}

export async function loadCampaignNpcs(supabase: ServerClient, campaignId: string, userId: string, options: { uncheckedOnly?: boolean } = {}): Promise<NpcListResponse> {
  const [characters, members, campaign] = await Promise.all([
    all((from, to) => {
      const query = supabase
        .from('characters')
        .select('id, public_id, owner_id, status, key_version, created_at, updated_at, npc:campaign_npcs!inner(revealed, controller_id, controller_can_play, combat, updated_at)')
        .eq('campaign_id', campaignId)
        .eq('kind', 'npc');
      return (options.uncheckedOnly ? query.eq('npc.story_checked', false) : query).order('created_at', { ascending: true }).order('id').range(from, to);
    }),
    all((from, to) => supabase.from('campaign_members').select('user_id, role').eq('campaign_id', campaignId).order('user_id').range(from, to)),
    supabase.from('campaigns').select('owner_id').eq('id', campaignId).maybeSingle(),
  ]);
  noteUnread(campaign.error);
  const dmIds = [...new Set([...members.filter((row) => isCampaignDm(toCampaignRole(row.role))).map((row) => row.user_id), ...(campaign.data ? [campaign.data.owner_id] : [])])];
  const memberKeys: NpcListResponse['memberKeys'] = {};
  if (dmIds.includes(userId)) {
    const profiles = await Promise.all(idChunks(members.map((row) => row.user_id)).map((ids) => supabase.from('profiles').select('id, public_key_x25519, public_key_mlkem').in('id', ids)));
    noteUnread(...profiles.map((page) => page.error));
    for (const profile of profiles.flatMap((page) => page.data ?? [])) {
      memberKeys[profile.id] =
        profile.public_key_x25519 && profile.public_key_mlkem ? { x25519PublicKey: profile.public_key_x25519, mlkemPublicKey: profile.public_key_mlkem } : null;
    }
  }
  if (characters.length === 0) return { records: [], signers: {}, dmIds, memberKeys };

  const parts = await Promise.all(
    idChunks(characters.map((character) => character.id)).map((ids) =>
      Promise.all([
        all((from, to) => supabase.from('character_sections').select('character_id, section, key_version, revision, iv, ciphertext, owner_signature, signed_by').in('character_id', ids).order('character_id').order('section').range(from, to)),
        all((from, to) =>
          supabase
            .from('character_key_grants')
            .select('character_id, section, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key')
            .in('character_id', ids)
            .in('recipient_kind', ['campaign', 'campaign_gm', 'controller'])
            .order('id')
            .range(from, to),
        ),
      ]),
    ),
  );
  const sections = Map.groupBy(parts.flatMap(([rows]) => rows), (row) => row.character_id);
  const grants = Map.groupBy(parts.flatMap(([, rows]) => rows), (row) => row.character_id);

  const records: NpcRecord[] = characters.flatMap((character) => {
    const status = toCharacterStatus(character.status);
    // One-to-one: PostgREST returns an object, the generated types an array
    const embedded: unknown = character.npc;
    const settings = parseNpcSettingsRow(Array.isArray(embedded) ? embedded[0] : embedded);
    const combat = toNpcCombat(settings?.combat);
    if (!status || !settings || !combat) return [];
    const record: NpcRecord = {
      id: character.id,
      publicId: character.public_id,
      status,
      keyVersion: character.key_version,
      campaignId,
      ownerId: character.owner_id,
      createdAt: character.created_at,
      // Sheet saves touch the character; reveal and assignment touch the settings
      updatedAt: Date.parse(settings.updated_at) > Date.parse(character.updated_at) ? settings.updated_at : character.updated_at,
      settings: { revealed: settings.revealed, controllerId: settings.controller_id, canPlay: settings.controller_can_play, combat },
      sections: {},
    };
    for (const row of sections.get(character.id) ?? []) {
      const section = toCharacterSection(row.section);
      if (!section || row.key_version !== character.key_version) continue;
      const envelope = sectionRowToEnvelope(row);
      if (!envelope) continue;
      const keys = (grants.get(character.id) ?? []).flatMap((grant): NpcGrantKey[] => {
        const recipientKind = toNpcRecipientKind(grant.recipient_kind);
        if (grant.section !== section || grant.key_version !== row.key_version) return [];
        // Only for the grants of this section: converting every key for every section holds up the server
        const wrappedKey = byteaToBase64(grant.wrapped_key);
        if (!recipientKind || !wrappedKey) return [];
        // Only grants addressed to this campaign or to the caller
        if (recipientKind === 'controller' ? grant.recipient_id !== userId : grant.recipient_id !== campaignId) return [];
        return [{ recipientKind, campaignKeyVersion: grant.campaign_key_version, wrappedKey }];
      });
      record.sections[section] = { envelope, signedBy: row.signed_by, grants: keys };
    }
    return [record];
  });

  const signed = records.flatMap((record) => Object.entries(record.sections).map(([name, section]) => ({ record, name, section })));
  const [people, origins] = await Promise.all([
    loadPeople(supabase, signed.flatMap(({ section }) => section.signedBy ?? [])),
    // Without a signature its author deleted their account; then what a DM confirmed counts
    originsOf('character_id', signed.flatMap(({ record, section }) => (section.envelope.sig ? [] : [record.id]))),
  ]);
  for (const { record, name, section } of signed) {
    const origin = section.envelope.sig ? undefined : origins.get(originKey(record.id, name, section.envelope.revision));
    if (origin) section.origin = origin;
  }
  const signers: NpcListResponse['signers'] = Object.fromEntries([...people.values()].map((person) => [person.id, person.signingKeys]));
  return { records, signers, dmIds, memberKeys };
}
