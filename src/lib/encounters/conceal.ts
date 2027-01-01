/**
 * Hidden opponents (plan 20261215_plan_encounter_gui.md, G7; a switch of the
 * prepared encounter, reworked in plan 20261220 phase 8). They join without
 * name and picture; both travel in their DM-only stats entry, so players
 * learn neither from the public events (`[EVT-4]`). Players see them as
 * unknown ("Unknown", or "Unknown undead" with the type's fog picture when
 * the encounter shows their kind) until a DM role sends `unveil`.
 */
import { monsterArt } from '../art';
import type { CreatureType } from '../srd/schema';
import { openNames } from './arrivals';
import { campOf } from './prepared';
import type { JoinedCombatant, PublicEvent, StatsEntry } from './events';
import type { Combatant, EncounterState } from './state';

/** Whether a combatant of the launch is hidden when the switch is on: monsters and NPCs among the opponents */
const concealable = (item: Pick<JoinedCombatant, 'side' | 'kind'>): boolean => item.kind !== 'pc' && campOf(item.side) === 'foe';

/**
 * The launch with its opponents hidden: name and picture move into their
 * stats entries. `kindOf` (encounters that show the kind) gives the creature
 * type of a stats entry's `source`; players then see the type and its fog picture.
 */
export function concealOpponents(
  combatants: readonly JoinedCombatant[],
  stats: readonly StatsEntry[],
  kindOf?: (source: string) => CreatureType | null,
  /** Whom to hide: the opponents, or the members of hidden factions too */
  hides: (item: JoinedCombatant) => boolean = concealable,
): { combatants: JoinedCombatant[]; stats: StatsEntry[] } {
  const sources = new Map(stats.flatMap((entry) => (entry.source ? [[entry.pid, entry.source] as const] : [])));
  const hidden = new Map(combatants.filter((item) => item.kind !== 'pc' && hides(item)).map((item) => [item.pid, item]));
  const joined = combatants.map((item): JoinedCombatant => {
    if (!hidden.has(item.pid)) return item;
    const { image: _image, ...rest } = item;
    const source = sources.get(item.pid);
    const creatureType = kindOf && source ? kindOf(source) : null;
    const art = monsterArt(creatureType);
    return { ...rest, name: '', hidden: true, ...(creatureType ? { creatureType } : {}), ...(creatureType && art ? { image: { art } } : {}) };
  });
  const entries = stats.map((entry) => {
    const item = hidden.get(entry.pid);
    if (!item) return entry;
    hidden.delete(entry.pid);
    return { ...entry, name: item.name, ...(item.image ? { image: item.image } : {}) };
  });
  // Hidden combatants without values still need their name for DM roles
  for (const item of hidden.values()) entries.push({ pid: item.pid, ac: null, hpMax: null, initMod: 0, name: item.name, ...(item.image ? { image: item.image } : {}) });
  return { combatants: joined, stats: entries };
}

/** The unveil of a hidden combatant, from what DM roles know of it; null when it isn't hidden or its name is unknown */
export function unveilEvent(state: EncounterState, pid: string): PublicEvent | null {
  const item = state.combatants.find((candidate) => candidate.pid === pid);
  if (!item?.hidden || !item.name) return null;
  return { t: 'unveil', pid, name: openNames(state, [{ pid, name: item.name }]).get(pid) ?? item.name, ...(item.image ? { image: item.image } : {}) };
}

/**
 * What players see. With `unknown`, hidden opponents stay in under the name
 * it gives for their creature type (null: kind unknown too); without it they
 * are left out, as in stored reports, which every member reads in their own language.
 */
export function playerView(whole: EncounterState, unknown?: (creatureType: CreatureType | null) => string): EncounterState {
  // Announced and called off before they came: to players they were never there
  const calledOff = (item: Combatant) => item.away && item.arrives === null && !item.there;
  const open = whole.reserve.length + whole.moved.length > 0 ? { ...whole, reserve: [], moved: [] } : whole;
  const state = open.combatants.some(calledOff) ? { ...open, combatants: open.combatants.filter((item) => !calledOff(item)) } : open;
  if (!state.combatants.some((item) => item.hidden)) return state;
  if (unknown) {
    const names = unknownNames([...state.combatants].filter((item) => item.hidden).sort((a, b) => a.joined - b.joined), unknown);
    const picture = (type: CreatureType | null) => {
      const art = type && monsterArt(type);
      return art ? { art } : null;
    };
    return { ...state, combatants: state.combatants.map((item) => (item.hidden ? { ...item, name: names.get(item.pid) ?? unknown(item.creatureType), image: picture(item.creatureType) } : item)) };
  }
  const hidden = new Set(state.combatants.filter((item) => item.hidden).map((item) => item.pid));
  return { ...state, combatants: state.combatants.filter((item) => !item.hidden), acts: state.acts.filter((record) => !hidden.has(record.pid)), selfEffects: state.selfEffects.filter((record) => !hidden.has(record.pid)), rolls: state.rolls.filter((record) => record.pid === undefined || !hidden.has(record.pid)), conditionMarks: state.conditionMarks.filter((mark) => !hidden.has(mark.pid)), actionMarks: state.actionMarks.filter((mark) => !hidden.has(mark.pid)) };
}

/** Names of hidden opponents for players, in join order; several of one kind are numbered as their names would be */
export function unknownNames(hidden: readonly { pid: string; creatureType?: CreatureType | null }[], unknown: (creatureType: CreatureType | null) => string): Map<string, string> {
  const labels = hidden.map((item) => [item.pid, unknown(item.creatureType ?? null)] as const);
  const totals = new Map<string, number>();
  for (const [, label] of labels) totals.set(label, (totals.get(label) ?? 0) + 1);
  const seen = new Map<string, number>();
  return new Map(
    labels.map(([pid, label]) => {
      const number = (seen.get(label) ?? 0) + 1;
      seen.set(label, number);
      return [pid, (totals.get(label) ?? 0) > 1 ? `${label} ${number}` : label];
    }),
  );
}
