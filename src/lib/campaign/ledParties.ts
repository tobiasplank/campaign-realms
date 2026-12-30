/**
 * The adventuring parties whose leader a member acts for: they hand out from
 * the storage of those parties (`players/distribute.astro`), and the menu
 * leads them there. Read with the member's own client (RLS).
 */
import type { ServerClient } from '../characters/server';

interface LeaderRow {
  party_id: string;
  leader: { owner_id: string; kind: string; npc: { controller_id: string | null } | { controller_id: string | null }[] | null } | null;
}

/** Who acts for the leader of a party: its owner, for an NPC its controller (else its owner) */
export function leadsParty({ leader }: LeaderRow, userId: string): boolean {
  if (!leader) return false;
  const npc = Array.isArray(leader.npc) ? leader.npc[0] : leader.npc;
  return (leader.kind === 'npc' && npc?.controller_id ? npc.controller_id : leader.owner_id) === userId;
}

/** Ids of the parties `userId` leads; `partyId` asks for that one alone */
export async function loadLedParties(supabase: ServerClient, campaignId: string, userId: string, partyId?: string) {
  const query = supabase
    .from('campaign_party_settings')
    .select('party_id, leader:characters!campaign_party_settings_leader_character_id_fkey(owner_id, kind, npc:campaign_npcs(controller_id))')
    .eq('campaign_id', campaignId)
    .not('leader_character_id', 'is', null);
  const { data, error } = await (partyId ? query.eq('party_id', partyId) : query);
  return { parties: (data ?? []).filter((row) => leadsParty(row, userId)).map((row) => row.party_id), error };
}
