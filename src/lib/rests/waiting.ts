/**
 * Rests of the group that started while a character's sheet did not hear of
 * it, opened for the owner's browser (src/components/play/usePlayRequests.ts)
 * and booked there. Loads only when one waits.
 */
import { ensureCampaignKeys } from '../campaign/keys';
import type { SupplyRules } from '../campaign/supplyRules';
import type { Identity } from '../crypto/identity';
import { parseDice, rollD20, rollFormula, type Rng } from '../play/dice';
import { endDay } from '../play/sustenance';
import { openRestWindow, spentUses, type CharacterPlayState, type PlayLimits } from '../play/state';
import { dailyNeeds } from '../items/load';
import { resolveBuild } from '../rules/srd521/choices';
import type { RulesContent } from '../rules/srd521/content';
import { restSwapSlots } from '../rules/srd521/restChoices';
import type { CharacterBuild, CharacterSheet } from '../rules/srd521/types';
import type { RestLength } from '../calendar/time';
import { parseRestPlan } from './plan';
import { openRestPart } from './seal';
import { finishesInTrance, holdsRest, takeRest, type LongRestRolls, type StartedRest, type TakenRest } from './take';
import type { StoredRest } from './wire';

/** The character as the page derived it */
export interface RestingCharacter {
  sheet: CharacterSheet;
  build: CharacterBuild;
  content: RulesContent;
}

/** What a rest asks of the sheet besides its limits */
export interface RestFacts {
  trance: boolean;
  /** Food and water a day needs, and the bonus of the save against going hungry; null where the campaign keeps no track of them */
  needs: { food: number; water: number; conSave: number } | null;
  /** Rests after which something may be chosen anew (prepared spells, Weapon Mastery) */
  chooses: Record<RestLength, boolean>;
}

export function restFacts({ sheet, build, content }: RestingCharacter, supplies: SupplyRules): RestFacts {
  const resolved = resolveBuild(build, content);
  const chooses = (rest: RestLength) => restSwapSlots(resolved, content, rest).length > 0;
  return {
    trance: finishesInTrance(build, content),
    needs: supplies.food ? { ...dailyNeeds(sheet.size), conSave: sheet.abilities.con.save } : null,
    chooses: { short: chooses('short'), long: chooses('long') },
  };
}

/** What can't be opened is left out and goes on waiting */
export async function openWaitingRests(campaignId: string, identity: Identity, stored: readonly StoredRest[]): Promise<StartedRest[]> {
  const keys = await ensureCampaignKeys(campaignId, identity);
  const rests: StartedRest[] = [];
  for (const rest of stored) {
    const plan = await openRestPart(keys, identity, rest.id, null, rest.plan, parseRestPlan);
    if (plan && rest.startedAt) rests.push({ id: rest.id, at: Date.parse(rest.startedAt), minutes: plan.minutes });
  }
  return rests.sort((a, b) => a.at - b.at);
}

/**
 * Dice that fall alike on every device of the player: two that take the same
 * rest over at once store the same sheet, so neither has to give way. The
 * rest's id is random and comes from the DM role's browser.
 */
export function restDice(restId: string, characterId: string): Rng {
  let seed = 2166136261;
  for (const char of `${restId}|${characterId}`) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  return (sides) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return (((mixed ^ (mixed >>> 14)) >>> 0) % sides) + 1;
  };
}

/** The formalities of a Long Rest nobody has to roll for by hand: item charges and the save of a day with too little food */
export function longRestRolls(state: CharacterPlayState, limits: PlayLimits, { needs }: RestFacts, rng: Rng): LongRestRolls {
  const regained: Record<string, number> = {};
  for (const use of limits.uses) {
    const formula = use.regain && spentUses(state, use.key) > 0 ? parseDice(use.regain) : null;
    if (formula) regained[use.key] = rollFormula(formula, rng).total;
  }
  const hungry = needs && state.sustenance && endDay(state.sustenance, needs).foodSave;
  return { needs, regained, ...(needs && hungry ? { foodSave: rollD20(needs.conSave, 'normal', rng).total } : {}) };
}

/** `before`: books what happened ahead of the rest and only counts with it; null when the sheet holds the rest already */
export function bookRest(current: CharacterPlayState, limits: PlayLimits, rest: StartedRest, facts: RestFacts, characterId: string, before = (now: CharacterPlayState) => now): TakenRest | null {
  if (holdsRest(current, rest)) return null;
  const state = before(current);
  const taken = takeRest(state, limits, rest, facts.trance, () => longRestRolls(state, limits, facts, restDice(rest.id, characterId)));
  // The choices stay open until the player answers; only campaigns with the rule of spellRule.ts ask for them by it
  return taken?.kind && facts.chooses[taken.kind] ? { ...taken, state: openRestWindow(taken.state, taken.kind) } : taken;
}
