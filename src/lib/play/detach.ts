/**
 * Play state of a character that leaves its campaign (plan section 7.9,
 * audit WP-15): campaign content stays in its campaign, so references to it
 * (`campaign:<id>@<revision>`) are removed from the state together with the
 * campaign-bound encounter marker. Picks, worn items, packs and counters of
 * SRD content stay as they are.
 */
import type { CharacterPlayState } from './state';
import type { Equipped } from './equipment';
import type { Packs } from './packs';

const CAMPAIGN = 'campaign:';

const isCampaign = (ref: string) => ref.startsWith(CAMPAIGN);
/** Keys like `<ref>|<stage>`, `<method>:<ref>|<stage>` or `item:<ref>` that name campaign content */
const namesCampaign = (key: string) => key.includes(CAMPAIGN);

function withoutKeys<T>(record: Record<string, T> | undefined): Record<string, T> | undefined {
  if (!record) return undefined;
  const kept = Object.entries(record).filter(([key]) => !namesCampaign(key));
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

function reduceEquipped(equipped: Equipped): Equipped {
  const next: Equipped = {};
  for (const [slot, item] of Object.entries(equipped) as Array<[keyof Equipped, Equipped[keyof Equipped]]>) {
    if (item && !isCampaign(item.ref)) next[slot] = item;
  }
  return next;
}

function reducePacks(packs: Packs): Packs | undefined {
  const next: Packs = {};
  for (const [key, pack] of Object.entries(packs)) {
    if (namesCampaign(key)) continue;
    next[key] = { ...pack, items: pack.items.filter((line) => !isCampaign(line.ref)) };
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** Removes every reference to campaign content, the markers of fights and rests of the group and choices a rule of the campaign kept open */
export function reducePlayState(state: CharacterPlayState): CharacterPlayState {
  const { encounter: _encounter, fights: _fights, restWindow: _restWindow, groupRest: _groupRest, restChoices, restBase, favoriteSpells, wear, repairs, equipped, packs, liquids, stowedFuel, ...rest } = state;
  const next: CharacterPlayState = { ...rest, spentUses: withoutKeys(state.spentUses) ?? {} };
  if (restChoices) {
    const picks = Object.entries(restChoices)
      .map(([slot, refs]) => [slot, refs.filter((ref) => !isCampaign(ref))] as const)
      .filter(([, refs]) => refs.length > 0);
    if (picks.length > 0) next.restChoices = Object.fromEntries(picks);
    // The sheet loses the same references, so what it said without them still fits
    const bases = picks.flatMap(([slot]) => (restBase?.[slot] ? [[slot, { ...restBase[slot], picks: restBase[slot].picks.filter((ref) => !isCampaign(ref)) }] as const] : []));
    if (bases.length > 0) next.restBase = Object.fromEntries(bases);
  }
  const favorites = favoriteSpells?.filter((ref) => !isCampaign(ref));
  if (favorites && favorites.length > 0) next.favoriteSpells = favorites;
  const keptWear = withoutKeys(wear);
  if (keptWear) next.wear = keptWear;
  const keptRepairs = withoutKeys(repairs);
  if (keptRepairs) next.repairs = keptRepairs;
  if (equipped) next.equipped = reduceEquipped(equipped);
  const keptPacks = packs && reducePacks(packs);
  if (keptPacks) next.packs = keptPacks;
  const keptLiquids = withoutKeys(liquids);
  if (keptLiquids) next.liquids = keptLiquids;
  const keptFuel = withoutKeys(stowedFuel);
  if (keptFuel) next.stowedFuel = keptFuel;
  return next;
}
