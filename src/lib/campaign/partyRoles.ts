/**
 * The role of a character in a party as one choice (plan
 * 20261221_plan_next_stage/04, FB-18): leader, deputy or neither. The
 * database decides who may appoint whom (`appoint_party_leader`,
 * `appoint_party_deputy`); this says which choices to offer.
 */
import type { PartyMembership } from './parties';
import { changeRoster, eligibleOf, isCharacterInactive, settingsOf, type Roster, type RosterAction } from './roster';

export type PartyRole = 'leader' | 'deputy' | 'none';

export interface PartyRoleChoice {
  partyId: string;
  current: PartyRole;
  /** What the caller may choose, the current role included */
  choices: PartyRole[];
}

/**
 * DM roles choose freely; the player of the leader appoints only the deputy.
 * NPCs lead when a DM role appoints them, but are no deputies. Null when the
 * caller has nothing to choose.
 */
export function partyRoles(input: {
  partyId: string;
  characterId: string;
  memberships: readonly PartyMembership[];
  roster: Roster;
  npcs: ReadonlySet<string>;
  isDm: boolean;
  /** Characters the caller acts for */
  own: ReadonlySet<string>;
}): PartyRoleChoice | null {
  const { partyId, characterId, memberships, roster, npcs, isDm, own } = input;
  const settings = settingsOf(roster, partyId);
  const leader = settings?.leaderCharacterId ?? null;
  const current: PartyRole = leader === characterId ? 'leader' : settings?.deputyCharacterId === characterId ? 'deputy' : 'none';
  const active = memberships.some((row) => row.partyId === partyId && row.characterId === characterId && row.status === 'active') && !isCharacterInactive(roster, characterId);
  const eligible = eligibleOf(partyId, memberships, roster, npcs).includes(characterId);
  const leadsParty = leader !== null && own.has(leader);
  const choices = (['leader', 'deputy', 'none'] as const).filter((role) => {
    if (role === current) return true;
    if (role === 'leader') return isDm && active;
    // The leader's own player can't step down here (that is a vote or a DM role's word)
    if (current === 'leader' && !isDm) return false;
    if (role === 'deputy') return eligible && (isDm || leadsParty);
    return isDm || leadsParty;
  });
  return choices.length > 1 ? { partyId, current, choices } : null;
}

/** The changes from one role to another, in order: a role held before ends first */
export function roleActions(characterId: string, role: Pick<PartyRoleChoice, 'partyId' | 'current'>, next: PartyRole): RosterAction[] {
  const { partyId, current } = role;
  if (next === current) return [];
  const actions: RosterAction[] = [];
  if (current === 'deputy') actions.push({ action: 'deputy', partyId, characterId: null });
  if (current === 'leader') actions.push({ action: 'appoint', partyId, characterId: null });
  if (next === 'leader') actions.push({ action: 'appoint', partyId, characterId });
  if (next === 'deputy') actions.push({ action: 'deputy', partyId, characterId });
  return actions;
}

export async function changePartyRole(campaignId: string, characterId: string, role: PartyRoleChoice, next: PartyRole): Promise<void> {
  for (const action of roleActions(characterId, role, next)) await changeRoster(campaignId, action);
}
