/**
 * Party leaders, votes and inactive characters and parties (plan
 * documentation/20261211_plan_campaign_dashboard_modules.md, section 3).
 *
 * The database decides (private.recount_party_leader); the tally here
 * mirrors its rules so the page can show "2 of 3 votes, 2 needed" without
 * asking the server. Plaintext ids only.
 */
import type { PartyMembership } from './parties';
import { fetchWire } from '../api/client';
import { arr, looseObject, nullable, obj, oneOf, str, type Parser } from '../api/wire';

export interface PartySettings {
  partyId: string;
  inactiveSince: string | null;
  leaderCharacterId: string | null;
  leaderSource: 'dm' | 'vote' | null;
  leaderSince: string | null;
  /** Deputy leader (phase Q2): acts for the party when the leader is away */
  deputyCharacterId?: string | null;
}

export interface PartyVote {
  partyId: string;
  voterCharacterId: string;
  /** null: "no leader" */
  choiceCharacterId: string | null;
}

export interface Roster {
  settings: PartySettings[];
  votes: PartyVote[];
  /** Ids of characters a DM role set inactive */
  inactiveCharacters: string[];
}

export const EMPTY_ROSTER: Roster = { settings: [], votes: [], inactiveCharacters: [] };

export const settingsOf = (roster: Roster, partyId: string): PartySettings | null =>
  roster.settings.find((entry) => entry.partyId === partyId) ?? null;

export const isPartyInactive = (roster: Roster, partyId: string): boolean => settingsOf(roster, partyId)?.inactiveSince != null;

export const isCharacterInactive = (roster: Roster, characterId: string): boolean => roster.inactiveCharacters.includes(characterId);

/** Characters that may vote and lead: accepted members that aren't inactive */
/** `npcs`: NPC ids; NPCs never vote and can't be elected (private.party_eligible) */
const NO_NPCS: ReadonlySet<string> = new Set();

export function eligibleOf(partyId: string, memberships: readonly PartyMembership[], roster: Roster, npcs: ReadonlySet<string> = NO_NPCS): string[] {
  return memberships
    .filter((row) => row.partyId === partyId && row.status === 'active' && !isCharacterInactive(roster, row.characterId) && !npcs.has(row.characterId))
    .map((row) => row.characterId);
}

export interface Tally {
  eligible: number;
  /** Votes a candidate needs: more than half of the eligible characters */
  needed: number;
  /** Valid votes per candidate; the key '' counts votes for "no leader" */
  counts: Map<string, number>;
  /** Valid votes against the current leader (other candidate or "no leader") */
  against: number;
}

/** Counts the votes of a party the way the database does */
export function tallyParty(partyId: string, memberships: readonly PartyMembership[], roster: Roster, npcs: ReadonlySet<string> = NO_NPCS): Tally {
  const eligible = new Set(eligibleOf(partyId, memberships, roster, npcs));
  const leader = settingsOf(roster, partyId)?.leaderCharacterId ?? null;
  const counts = new Map<string, number>();
  let against = 0;
  for (const vote of roster.votes) {
    if (vote.partyId !== partyId || !eligible.has(vote.voterCharacterId)) continue;
    if (vote.choiceCharacterId !== null && !eligible.has(vote.choiceCharacterId)) continue;
    const key = vote.choiceCharacterId ?? '';
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (leader !== null && vote.choiceCharacterId !== leader) against += 1;
  }
  return { eligible: eligible.size, needed: Math.floor(eligible.size / 2) + 1, counts, against };
}

/** The vote a character cast in a party; undefined when it didn't vote */
export function voteOf(roster: Roster, partyId: string, voterCharacterId: string): string | null | undefined {
  const vote = roster.votes.find((entry) => entry.partyId === partyId && entry.voterCharacterId === voterCharacterId);
  return vote ? vote.choiceCharacterId : undefined;
}

// ---------------------------------------------------------------------------
// Browser: loading and actions through /api/campaigns/<id>/roster
// ---------------------------------------------------------------------------

export type RosterAction =
  | { action: 'vote'; partyId: string; voterCharacterId: string; choiceCharacterId: string | null }
  | { action: 'withdrawVote'; partyId: string; voterCharacterId: string }
  | { action: 'appoint'; partyId: string; characterId: string | null }
  | { action: 'deputy'; partyId: string; characterId: string | null }
  | { action: 'characterInactive'; characterId: string; inactive: boolean }
  | { action: 'partyInactive'; partyId: string; inactive: boolean };

const call = <T>(url: string, init: RequestInit | undefined, parser: Parser<T>): Promise<T> =>
  fetchWire(url, init, parser, (_status, message) => new Error(message ?? 'request failed'), { requireSuccess: true });

const rosterWire: Parser<Roster> = obj({
  settings: arr(
    obj(
      {
        partyId: str,
        inactiveSince: nullable(str),
        leaderCharacterId: nullable(str),
        leaderSource: nullable(oneOf(['dm', 'vote'] as const)),
        leaderSince: nullable(str),
      },
      { deputyCharacterId: nullable(str) },
    ),
  ),
  votes: arr(obj({ partyId: str, voterCharacterId: str, choiceCharacterId: nullable(str) })),
  inactiveCharacters: arr(str),
});

export async function fetchRoster(campaignId: string): Promise<Roster> {
  const { roster } = await call(`/api/campaigns/${campaignId}/roster`, undefined, looseObject({ roster: rosterWire }));
  return roster;
}

export async function changeRoster(campaignId: string, change: RosterAction): Promise<void> {
  await call(`/api/campaigns/${campaignId}/roster`, { method: 'POST', body: JSON.stringify(change) }, looseObject({}));
}
