/**
 * NPCs that travel with a party rest along (plan
 * 20261229_plan_shared_rest.md, step 4). Nobody but DM roles hears of them,
 * since a hidden NPC stays hidden: they stand in no list of the rest, and the
 * browser that starts the rest books it on their sheets.
 */
import { restOfLength } from '../calendar/time';
import type { CampaignKeys } from '../campaign/keys';
import type { OpenParty, PartyMembership } from '../campaign/parties';
import type { SupplyRules } from '../campaign/supplyRules';
import { loadSupplies } from '../campaign/supplyRulesPage';
import { CharacterApiError } from '../characters/client';
import { mayUse } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import { npcRulesContent } from '../encounters/npcCombat';
import { shortRestStatBlock } from '../npcs/blockSheet';
import { fetchNpcs, openNpcSection, openNpcSectionWith } from '../npcs/client';
import { fetchCheckedNpcs } from '../npcs/formerValues';
import { saveNpcSection } from '../npcs/saving';
import { parseNpcStatBlockPlay, parseNpcStatBlockSheet, restStatBlock, type NpcStatBlockPlay } from '../npcs/statBlock';
import { creatureMaxHp } from '../play/companions';
import { playLimits } from '../play/state';
import type { RulesContent } from '../rules/srd521/content';
import { deriveCharacterSheet } from '../rules/srd521/derive';
import type { MonsterData } from '../srd/schema';
import { loadWizardSources } from '../srd/wizardSources';
import { endRestDice, type StartedRest } from './take';
import { bookRest, restFacts } from './waiting';

const ATTEMPTS = 3;

export interface RestNpc {
  id: string;
  /** null while the card can't be opened */
  name: string | null;
}

/** Everyone in the resting party, or in a party of player characters of whom one rests; the caller sorts out who of them is an NPC */
export function travelsAlong(parties: readonly Pick<OpenParty, 'id' | 'cast'>[], memberships: readonly PartyMembership[], party: string | undefined, resting: ReadonlySet<string>): Set<string> {
  const active = memberships.filter(({ status }) => status === 'active');
  const groups = new Set(party ? [party] : parties.filter(({ id, cast }) => cast === 'pc' && active.some(({ partyId, characterId }) => partyId === id && resting.has(characterId))).map(({ id }) => id));
  return new Set(active.filter(({ partyId, characterId }) => groups.has(partyId) && !resting.has(characterId)).map(({ characterId }) => characterId));
}

/** The campaign's NPCs with values a rest changes */
export async function loadRestNpcs(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<RestNpc[]> {
  const list = await fetchNpcs(campaignId);
  return Promise.all(
    list.records
      .filter(({ status, settings }) => status === 'complete' && settings.combat !== 'none')
      .map(async (record) => {
        const card = await openNpcSection(record, 'card', list, keys, identity).catch(() => null);
        return { id: record.id, name: card?.ok ? card.value.name : null };
      }),
  );
}

/** null when the rest changes nothing: at 0 hit points nobody rests */
export function restCreature(play: NpcStatBlockPlay, data: MonsterData, minutes: number): NpcStatBlockPlay | null {
  const kind = play.damage >= creatureMaxHp(data) ? null : restOfLength(minutes);
  return kind === null ? null : kind === 'long' ? restStatBlock(play) : shortRestStatBlock(play, data);
}

/** NPCs a rest was not booked on */
export interface RestedNpcs {
  failed: string[];
  /** A former member wrote them, their values can't be right, and no DM confirmed them yet */
  unconfirmed: string[];
}

/** Books the rest on these NPCs; returns those it left out */
export async function restNpcs(campaignId: string, npcIds: readonly string[], rest: StartedRest, keys: CampaignKeys, identity: Identity): Promise<RestedNpcs> {
  let rules: Promise<RulesContent> | null = null;
  const content = () => (rules ??= loadWizardSources().then((sources) => npcRulesContent(campaignId, keys, identity, sources)));

  let rulesOfSupplies: Promise<SupplyRules> | null = null;
  const supplies = () => (rulesOfSupplies ??= loadSupplies(campaignId));

  /** false: it waits for a DM's confirmation */
  const restOne = async (npcId: string): Promise<boolean> => {
    const list = await fetchCheckedNpcs(campaignId, keys, identity, [npcId]);
    const record = list.records.find(({ id }) => id === npcId);
    if (!record) return true;
    if (record.settings.combat === 'statblock') {
      const [sheet, play] = await Promise.all([openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity), openNpcSectionWith(record, 'state', parseNpcStatBlockPlay, list, keys, identity)]);
      if (!sheet.ok || !play.ok) throw new Error('sheet not readable');
      if (!mayUse(sheet) || !mayUse(play)) return false;
      const rested = restCreature(play.value, sheet.value.statBlock, rest.minutes);
      if (rested) await saveNpcSection(campaignId, npcId, 'state', rested, play.handle, keys, identity);
    } else if (record.settings.combat === 'build') {
      const [sheet, play, known] = await Promise.all([openNpcSection(record, 'sheet', list, keys, identity), openNpcSection(record, 'state', list, keys, identity), content()]);
      if (!sheet.ok || !play.ok) throw new Error('sheet not readable');
      if (!mayUse(sheet) || !mayUse(play)) return false;
      const { build } = sheet.value;
      const derived = deriveCharacterSheet(build, known);
      // Nobody is asked anything on behalf of an NPC
      const facts = { ...restFacts({ sheet: derived, build, content: known }, await supplies()), chooses: { short: false, long: false } };
      const taken = bookRest(play.value, playLimits(derived, known, null), rest, facts, npcId);
      if (taken) await saveNpcSection(campaignId, npcId, 'state', endRestDice(taken.state), play.handle, keys, identity);
    }
    return true;
  };

  const left: RestedNpcs = { failed: [], unconfirmed: [] };
  for (const npcId of npcIds) {
    for (let attempt = 1; ; attempt++) {
      try {
        if (!(await restOne(npcId))) left.unconfirmed.push(npcId);
        break;
      } catch (err) {
        // Someone else stored the sheet in between: once more on what stands there now
        if (err instanceof CharacterApiError && err.status === 409 && attempt < ATTEMPTS) continue;
        console.error('[rests] Resting an NPC failed:', err);
        left.failed.push(npcId);
        break;
      }
    }
  }
  return left;
}
