/**
 * Adventuring parties (plan section 7.10, phase 10d).
 *
 * A party's name and description are campaign content of kind 'party'
 * (end-to-end encrypted with a content key under the campaign key). Who is in
 * which party is plaintext in `campaign_party_members`, reached through
 * /api/campaigns/<id>/parties. Parties structure roleplay; they have no keys
 * and are no security boundary.
 */
import { ALREADY_DECIDED, AlreadyDecidedError } from './alreadyDecided';
import type { CampaignKeys } from './keys';
import type { Identity } from '../crypto/identity';
import type { LocalizedText } from '../srd/content';
import { isObject } from '../validate';
import { PARTY_MEMBER_STATUSES, type PartyMemberStatus } from '../../types/database.types';
import { fetchWire } from '../api/client';
import { shared } from '../api/shared';
import { arr, looseObject, obj, oneOf, str, type Parser } from '../api/wire';
import { uuidV7 } from '../crypto/campaignContent';
import {
  deleteCampaignContent,
  fetchCampaignContent,
  openCampaignContent,
  saveCampaignContent,
  type ContentHandle,
} from '../campaignContent/client';
import { PARTY_CONTENT } from './partyKinds';
import type { ContentRecord } from '../campaignContent/wire';
import type { RulesetManifest } from '../campaignContent/payload';
import type { PartyCast, PartyPayload, PartyPicture } from './party';
import { saveWithRetry } from '../campaignContent/library';
import { compareLabels } from '../ui/collate';

export interface PartyMembership {
  partyId: string;
  characterId: string;
  status: PartyMemberStatus;
  createdAt: string;
}

export interface OpenParty {
  id: string;
  lineageId: string;
  name: LocalizedText;
  description: LocalizedText;
  /** Party of player characters or of NPCs, chosen where it was created */
  cast: PartyCast;
  /** Optional picture above the party's card */
  picture?: PartyPicture;
  handle: ContentHandle;
}

const MAX_PARTY_NAME = 80;
const MAX_PARTY_DESCRIPTION = 1000;
export const PARTY_LIMITS = { name: MAX_PARTY_NAME, description: MAX_PARTY_DESCRIPTION } as const;

const partiesUrl = (campaignId: string) => `/api/campaigns/${campaignId}/parties`;

const request = <T>(url: string, init: RequestInit, parser: Parser<T>): Promise<T> =>
  fetchWire(url, init, parser, (status, message) => new Error(message ?? String(status)));

const membershipWire: Parser<PartyMembership> = obj({ partyId: str, characterId: str, status: oneOf(PARTY_MEMBER_STATUSES), createdAt: str });

/** One party; null when the caller can't open it */
export async function openParty(record: ContentRecord, keys: CampaignKeys, identity: Identity): Promise<OpenParty | null> {
  const result = await openCampaignContent(PARTY_CONTENT, record, keys, identity);
  if (!result.ok || result.value.kind !== 'party') return null;
  const { payload } = result.value;
  return { id: result.handle.id, lineageId: payload.lineageId, name: payload.name, description: payload.body, cast: payload.cast ?? 'pc', ...(payload.picture ? { picture: payload.picture } : {}), handle: result.handle };
}

/** Parties the caller can open, sorted by name in `locale` */
export async function loadParties(campaignId: string, keys: CampaignKeys, identity: Identity, nameOf: (text: LocalizedText) => string): Promise<OpenParty[]> {
  const records = await fetchCampaignContent(campaignId, ['party']);
  const opened = await Promise.all(records.map((record) => openParty(record, keys, identity)));
  return opened.filter((party): party is OpenParty => party !== null).sort((a, b) => compareLabels(nameOf(a.name), nameOf(b.name)));
}

/** Creates or renames a party; texts in other languages are kept */
export async function saveParty(
  campaignId: string,
  /** `cast` and `id` apply to new parties; a renamed party keeps its own. `picture`: null removes it, missing keeps the one it has */
  input: { previous: OpenParty | null; id?: string; locale: string; name: string; description: string; cast?: PartyCast; picture?: PartyPicture | null },
  keys: CampaignKeys,
  identity: Identity,
): Promise<OpenParty> {
  const { previous, locale } = input;
  const payload: PartyPayload = {
    v: 1,
    lineageId: previous?.lineageId ?? uuidV7(),
    name: { ...previous?.name, [locale]: input.name.trim().slice(0, MAX_PARTY_NAME) },
    body: { ...previous?.description, [locale]: input.description.trim().slice(0, MAX_PARTY_DESCRIPTION) },
  };
  const cast = previous?.cast ?? input.cast ?? 'pc';
  if (cast === 'npc') payload.cast = 'npc';
  const picture = input.picture === undefined ? previous?.picture : (input.picture ?? undefined);
  if (picture) payload.picture = picture;
  const handle = await saveWithRetry(() =>
    saveCampaignContent(PARTY_CONTENT, { campaignId, kind: 'party', visibility: 'party', payload, ...(previous ? { previous: previous.handle } : { id: input.id }) }, keys, identity),
  );
  return { id: handle.id, lineageId: payload.lineageId, name: payload.name, description: payload.body, cast, ...(picture ? { picture } : {}), handle };
}

/** Dissolves a party; its memberships go with it (foreign key cascade) */
export async function deleteParty(campaignId: string, partyId: string): Promise<void> {
  await deleteCampaignContent(campaignId, partyId);
}

/** Removes a dissolved party from the unlock scopes of the ruleset manifest */
export function forgetParty(manifest: RulesetManifest, partyId: string): RulesetManifest {
  let changed = false;
  const characterOptions: RulesetManifest['characterOptions'] = {};
  for (const [id, rule] of Object.entries(manifest.characterOptions)) {
    if (rule.scope !== 'all' && rule.scope.parties.includes(partyId)) {
      changed = true;
      characterOptions[id] = { ...rule, scope: { ...rule.scope, parties: rule.scope.parties.filter((party) => party !== partyId) } };
    } else {
      characterOptions[id] = rule;
    }
  }
  return changed ? { ...manifest, characterOptions } : manifest;
}

/**
 * The memberships a player's page shows: of everyone they know by name, and of
 * the others they travel with only those in the parties of their own characters.
 */
export function knownMemberships(memberships: readonly PartyMembership[], { named, own }: { named: ReadonlySet<string>; own: ReadonlySet<string> }): PartyMembership[] {
  const parties = new Set(memberships.filter((row) => row.status === 'active' && own.has(row.characterId)).map((row) => row.partyId));
  return memberships.filter((row) => named.has(row.characterId) || parties.has(row.partyId));
}

/**
 * What a player's page of NPCs shows: the NPCs they know or play, and of the
 * memberships only those of them and of player characters. Whom they travel
 * with without knowing stands in their own party on the characters page.
 */
export function npcsForPlayer<T extends { id: string; name: string | null; revealed: boolean; controllerId: string | null }>(
  npcs: readonly T[],
  memberships: readonly PartyMembership[],
  { userId, characters }: { userId: string; characters: ReadonlySet<string> },
): { npcs: T[]; memberships: PartyMembership[] } {
  const known = npcs.filter((npc) => npc.name !== null || npc.revealed || npc.controllerId === userId);
  const ids = new Set([...characters, ...known.map(({ id }) => id)]);
  return { npcs: known, memberships: memberships.filter((row) => ids.has(row.characterId)) };
}

/** Who is in which party; islands of a page share one load */
export async function fetchMemberships(campaignId: string): Promise<PartyMembership[]> {
  const load = shared(`memberships:${campaignId}`, { campaignId, tables: ['campaign_party_members', 'campaign_members', 'characters', 'campaign_content'] }, () =>
    request(partiesUrl(campaignId), {}, looseObject({ memberships: arr(membershipWire) })),
  );
  return [...(await load).memberships];
}

/** DM roles add directly; for players the server stores a request */
export async function joinParty(campaignId: string, partyId: string, characterId: string): Promise<PartyMembership> {
  return (await request(partiesUrl(campaignId), { method: 'POST', body: JSON.stringify({ partyId, characterId }) }, looseObject({ membership: membershipWire }))).membership;
}

/** A DM role's answer to a request that still waits; the route names it when it doesn't any more */
const answerRequest = async (campaignId: string, method: 'PATCH' | 'DELETE', body: Record<string, string | boolean>): Promise<void> => {
  await fetchWire(partiesUrl(campaignId), { method, body: JSON.stringify(body) }, looseObject({}), (status, message, answer) => (isObject(answer) && answer.code === ALREADY_DECIDED ? new AlreadyDecidedError() : new Error(message ?? String(status))));
};

export const acceptPartyRequest = (campaignId: string, partyId: string, characterId: string): Promise<void> => answerRequest(campaignId, 'PATCH', { partyId, characterId });

/** Unlike `leaveParty` it never takes out a character another DM role accepted in the meantime */
export const declinePartyRequest = (campaignId: string, partyId: string, characterId: string): Promise<void> => answerRequest(campaignId, 'DELETE', { partyId, characterId, onlyRequest: true });

export async function leaveParty(campaignId: string, partyId: string, characterId: string): Promise<void> {
  await request(partiesUrl(campaignId), { method: 'DELETE', body: JSON.stringify({ partyId, characterId }) }, looseObject({}));
}

/** Parties of a character; `activeOnly` leaves out open requests (unlocks only count accepted memberships) */
export function partiesOf(characterId: string, memberships: readonly PartyMembership[], activeOnly = false): string[] {
  return memberships.filter((row) => row.characterId === characterId && (!activeOnly || row.status === 'active')).map((row) => row.partyId);
}

/**
 * Whom the parties of one cast don't hold: who is in no party at all, and who
 * is only in parties of the other cast, with these parties. Together with the
 * members of the cast's own parties that is everyone.
 */
export function outsideParties<P extends { id: string; cast: PartyCast }>(ids: readonly string[], parties: readonly P[], memberships: readonly PartyMembership[], cast: PartyCast): { loose: string[]; elsewhere: { id: string; parties: P[] }[] } {
  const loose: string[] = [];
  const elsewhere: { id: string; parties: P[] }[] = [];
  for (const id of ids) {
    const own = partiesOf(id, memberships, true);
    const held = parties.filter((party) => own.includes(party.id));
    if (held.length === 0) loose.push(id);
    else if (held.every((party) => party.cast !== cast)) elsewhere.push({ id, parties: held });
  }
  return { loose, elsewhere };
}

/** Character ids in a party (accepted memberships) */
export function membersOf(partyId: string, memberships: readonly PartyMembership[]): Set<string> {
  return new Set(memberships.filter((row) => row.partyId === partyId && row.status === 'active').map((row) => row.characterId));
}
