/**
 * Player management (plan section 7.11): what the server can tell without
 * decrypting. The menu counter adds party requests and completed
 * characters whose current sheet revision has no approval. The real
 * approval state (signature and hash) is checked in the browser.
 *
 * The dashboard (plan 20261211, section 2) lists the same items with ids,
 * plus proposals waiting for the caller. Names are decrypted in the browser.
 */
import { campaignApprovalMode } from './approvalMode';
import { noteUnread } from '../characters/server';
import { counted, unjudgedOf, type OpenItem, type OpenItems, type OpenItemsCampaign } from './openItems';
import type { createSupabaseServerClient } from '../supabase';
import { isCampaignDm } from '../rbac';
import { toCampaignRole } from './roles';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

export interface AttentionPartyRequest {
  partyId: string;
  characterId: string;
  createdAt: string;
}

export interface AttentionCharacter {
  characterId: string;
  publicId: string;
  /** When the item became open: last sheet change or proposal update */
  at: string;
}

/** Open items of the dashboard's "Needs you" zone, as plaintext ids */
export interface CampaignAttention {
  /** DM roles: party requests to accept or decline */
  partyRequests: AttentionPartyRequest[];
  /** DM roles: requests of players for items (plan 20261221_plan_next_stage/06_text_items.md, phase 6) */
  itemRequests: { characterId: string; createdAt: string }[];
  /** DM roles: completed characters whose current sheet has no approval */
  unapproved: AttentionCharacter[];
  /** DM roles: proposals the player answered, until one of them has opened the answers or approved the character. Players: proposals sent to their characters */
  proposals: AttentionCharacter[];
}

/**
 * Completed player characters of the campaign whose current sheet revision
 * has no approval. Characters of DM roles need no
 * approval, so they never count; that covers the viewer's own characters
 * when the viewer is a DM role. With `ownerId` only that member's characters
 * (a player's own readiness line, S7).
 */
export const listUnapprovedCharacters = async (supabase: ServerClient, campaignId: string, ownerId?: string): Promise<AttentionCharacter[]> =>
  (await listUnapprovedIn(supabase, [campaignId], ownerId)).map(({ characterId, publicId, at }) => ({ characterId, publicId, at }));

/** The same for several campaigns at once */
export async function listUnapprovedIn(supabase: ServerClient, campaignIds: readonly string[], ownerId?: string): Promise<(AttentionCharacter & { campaignId: string })[]> {
  if (campaignIds.length === 0) return [];
  const characterQuery = supabase.from('characters').select('id, public_id, key_version, owner_id, campaign_id').in('campaign_id', campaignIds).eq('kind', 'pc').eq('status', 'complete');
  const [{ data: rows, error: rowsError }, { data: members, error: membersError }] = await Promise.all([
    ownerId ? characterQuery.eq('owner_id', ownerId) : characterQuery,
    supabase.from('campaign_members').select('campaign_id, user_id, role').in('campaign_id', campaignIds),
  ]);
  noteUnread(rowsError, membersError);
  const dms = new Set((members ?? []).filter((member) => isCampaignDm(toCampaignRole(member.role))).map((member) => `${member.campaign_id}:${member.user_id}`));
  const characters = (rows ?? []).flatMap((character) => (character.campaign_id !== null && !dms.has(`${character.campaign_id}:${character.owner_id}`) ? [{ ...character, campaign_id: character.campaign_id }] : []));
  const ids = characters.map((character) => character.id);
  if (ids.length === 0) return [];
  const [{ data: sheets, error: sheetsError }, { data: approvals, error: approvalsError }] = await Promise.all([
    supabase.from('character_sections').select('character_id, key_version, revision, updated_at').eq('section', 'sheet').in('character_id', ids),
    supabase.from('character_approvals').select('character_id, key_version, revision').in('character_id', ids),
  ]);
  noteUnread(sheetsError, approvalsError);
  const byId = new Map(characters.map((character) => [character.id, character]));
  const result: (AttentionCharacter & { campaignId: string })[] = [];
  for (const sheet of sheets ?? []) {
    const character = byId.get(sheet.character_id);
    if (!character || character.key_version !== sheet.key_version) continue;
    const approved = (approvals ?? []).some(
      (row) => row.character_id === sheet.character_id && row.key_version === sheet.key_version && row.revision === sheet.revision,
    );
    if (!approved) result.push({ campaignId: character.campaign_id, characterId: character.id, publicId: character.public_id, at: sheet.updated_at });
  }
  return result;
}

/**
 * Open requests for the menu's badge. Sheets without an approval count only
 * where every change waits for one: which ones break a rule, only a browser
 * with the keys can say, and the dashboard then corrects the badge
 * (`tellCount`).
 */
export async function countPlayerAttention(supabase: ServerClient, campaignId: string): Promise<number> {
  const [{ count: requests, error: requestsError }, { count: items, error: itemsError }, unapproved] = await Promise.all([
    supabase.from('campaign_party_members').select('party_id', { count: 'exact', head: true }).eq('campaign_id', campaignId).eq('status', 'requested'),
    supabase.from('campaign_inventory_entries').select('id', { count: 'exact', head: true }).eq('campaign_id', campaignId).eq('is_request', true).eq('status', 'pending'),
    supabase
      .from('campaigns')
      .select('module_settings')
      .eq('id', campaignId)
      .maybeSingle()
      .then(({ data, error }) => {
        noteUnread(error);
        return campaignApprovalMode(data?.module_settings) === 'always' ? listUnapprovedCharacters(supabase, campaignId) : [];
      }),
  ]);
  noteUnread(requestsError, itemsError);
  return (requests ?? 0) + (items ?? 0) + unapproved.length;
}

/** Answers no DM role has dealt with: an approval given after them shows that the character was looked at with them */
export function withoutApprovedSince<T extends { character_id: string; updated_at: string }>(answered: readonly T[], approvals: readonly { character_id: string; approved_at: string }[]): T[] {
  return answered.filter((row) => !approvals.some((approval) => approval.character_id === row.character_id && Date.parse(approval.approved_at) >= Date.parse(row.updated_at)));
}

/** The proposals the player answered and no DM role has opened since; a failed read of the approvals shows all of them */
async function listUnreadAnswers(supabase: ServerClient, campaignIds: readonly string[]) {
  const { data, error } = await supabase
    .from('character_proposals')
    .select('campaign_id, character_id, updated_at, characters!inner(public_id, owner_id)')
    .in('campaign_id', campaignIds)
    .eq('status', 'answered')
    .is('answers_seen_at', null);
  if (!data || data.length === 0) return { data, error };
  const { data: approvals, error: approvalsError } = await supabase.from('character_approvals').select('character_id, approved_at').in('character_id', data.map((row) => row.character_id));
  return { data: withoutApprovedSince(data, approvals ?? []), error: approvalsError };
}

/**
 * Open items for the caller. RLS decides what the queries see; `isDm`
 * decides which items are the caller's to act on.
 */
export async function loadCampaignAttention(supabase: ServerClient, campaignId: string, userId: string, isDm: boolean): Promise<CampaignAttention> {
  const proposalsQuery = isDm
    ? listUnreadAnswers(supabase, [campaignId])
    : supabase.from('character_proposals').select('character_id, updated_at, characters!inner(public_id, owner_id)').eq('campaign_id', campaignId).eq('status', 'sent');
  const itemRequestsQuery = supabase
    .from('campaign_inventory_entries')
    .select('created_at, campaign_inventory_parties(character_id)')
    .eq('campaign_id', campaignId)
    .eq('is_request', true)
    .eq('status', 'pending')
    .order('created_at');
  const [{ data: requests, error: requestsError }, unapproved, { data: proposals, error: proposalsError }, { data: items, error: itemsError }] = await Promise.all([
    isDm
      ? supabase.from('campaign_party_members').select('party_id, character_id, created_at').eq('campaign_id', campaignId).eq('status', 'requested')
      : Promise.resolve({ data: [] as { party_id: string; character_id: string; created_at: string }[], error: null }),
    isDm ? listUnapprovedCharacters(supabase, campaignId) : Promise.resolve([]),
    proposalsQuery,
    isDm ? itemRequestsQuery : Promise.resolve({ data: [] as { created_at: string; campaign_inventory_parties: { character_id: string | null }[] }[], error: null }),
  ]);
  noteUnread(requestsError, proposalsError, itemsError);
  return {
    partyRequests: (requests ?? []).map((row) => ({ partyId: row.party_id, characterId: row.character_id, createdAt: row.created_at })),
    unapproved,
    itemRequests: (items ?? []).flatMap((row) => {
      const characterId = row.campaign_inventory_parties[0]?.character_id;
      return characterId ? [{ characterId, createdAt: row.created_at }] : [];
    }),
    proposals: (proposals ?? [])
      // Players act only on proposals to their own characters
      .filter((row) => isDm || row.characters.owner_id === userId)
      .map((row) => ({ characterId: row.character_id, publicId: row.characters.public_id, at: row.updated_at })),
  };
}

/**
 * What waits in all campaigns of a member, for the page after signing in: the
 * same items as above, counted per campaign, read for all of them at once.
 * Sheets without an approval count as in `countPlayerAttention`.
 */
export async function loadOpenItems(supabase: ServerClient, userId: string, campaigns: readonly OpenItemsCampaign[]): Promise<OpenItems> {
  const led = campaigns.filter((campaign) => campaign.isDm).map((campaign) => campaign.id);
  const played = campaigns.filter((campaign) => !campaign.isDm).map((campaign) => campaign.id);
  const none = Promise.resolve({ data: [], error: null });
  const [parties, items, answers, sheets, proposals] = await Promise.all([
    led.length > 0 ? supabase.from('campaign_party_members').select('campaign_id, created_at').in('campaign_id', led).eq('status', 'requested') : none,
    led.length > 0 ? supabase.from('campaign_inventory_entries').select('campaign_id, created_at').in('campaign_id', led).eq('is_request', true).eq('status', 'pending') : none,
    led.length > 0 ? listUnreadAnswers(supabase, led) : none,
    listUnapprovedIn(supabase, led),
    // Players act only on proposals to their own characters
    played.length > 0
      ? supabase.from('character_proposals').select('campaign_id, character_id, updated_at, characters!inner(public_id, owner_id)').in('campaign_id', played).eq('status', 'sent').eq('characters.owner_id', userId)
      : none,
  ]);
  noteUnread(parties.error, items.error, answers.error, proposals.error);
  const rulesOf = new Map(campaigns.map((campaign) => [campaign.id, campaign.rules]));
  const every = new Set(campaigns.filter((campaign) => campaign.approvesAll).map((campaign) => campaign.id));
  const open = [
    ...(proposals.data ?? []).map((row): OpenItem => ({ kind: 'proposal', campaignId: row.campaign_id, characterId: row.character_id, publicId: row.characters.public_id, at: row.updated_at })),
    ...counted('approval', sheets.filter((sheet) => every.has(sheet.campaignId))),
    ...counted('party', (parties.data ?? []).map((row) => ({ campaignId: row.campaign_id, at: row.created_at }))),
    ...counted('item', (items.data ?? []).map((row) => ({ campaignId: row.campaign_id, at: row.created_at }))),
    ...counted('answer', (answers.data ?? []).map((row) => ({ campaignId: row.campaign_id, at: row.updated_at }))),
  ];
  return { items: open, unjudged: unjudgedOf(sheets.filter((sheet) => !every.has(sheet.campaignId)).map((sheet) => ({ ...sheet, rules: rulesOf.get(sheet.campaignId) ?? '' }))) };
}
