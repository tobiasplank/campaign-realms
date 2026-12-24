/**
 * The lobby's line-up (plan 20261215_plan_encounter_gui.md, G7): player
 * characters stand alone, monsters and NPCs of the same kind, side, picture
 * and name share one line with their count ("Wolf 3x"). Launch numbers
 * equal combatants ("Wolf 1", "Wolf 2"), so the number is taken off the name
 * here; players see the same public fields as DM roles, so both group alike.
 */
import { campOf, type Camp } from './prepared';
import { isUnknown, type Combatant, type EncounterState, type FightFaction } from './state';
import type { EncounterSide } from './sides';

export interface LobbyEntry {
  key: string;
  /** The shown name, without the launch number of grouped combatants */
  name: string;
  members: Combatant[];
}

const NUMBERED = / \d+$/;

export function lobbyEntries(combatants: readonly Combatant[], of: Camp | ((item: Combatant) => boolean)): LobbyEntry[] {
  const entries: LobbyEntry[] = [];
  const byKey = new Map<string, LobbyEntry>();
  for (const item of combatants) {
    if (typeof of === 'function' ? !of(item) : campOf(item.side) !== of) continue;
    if (item.kind === 'pc') {
      entries.push({ key: item.pid, name: item.name, members: [item] });
      continue;
    }
    const name = item.name.replace(NUMBERED, '') || item.name;
    const key = JSON.stringify([item.kind, item.side, name, item.image ?? null]);
    const entry = byKey.get(key);
    if (entry) {
      entry.members.push(item);
      continue;
    }
    const created = { key, name, members: [item] };
    byKey.set(key, created);
    entries.push(created);
  }
  for (const entry of entries) if (entry.members.length === 1) entry.name = entry.members[0]!.name;
  return entries;
}

/** A faction's line-up in the lobby; without a faction what players can't place, or a plain side */
export interface LobbySection {
  key: string;
  faction: FightFaction | null;
  unknown: boolean;
  side: EncounterSide;
  camp: Camp;
  entries: LobbyEntry[];
}

/** The lobby of a fight with factions: every faction in its order, then whoever has none */
export function lobbySections(state: Pick<EncounterState, 'factions' | 'combatants'>): LobbySection[] {
  const keyOf = (item: Combatant) => (item.faction ? `faction:${item.faction.id}` : isUnknown(item) ? 'unknown' : item.side);
  const keys = [...new Set([...state.factions.map((item) => `faction:${item.id}`), ...state.combatants.map(keyOf)])];
  return keys
    .flatMap((key): LobbySection[] => {
      const first = state.combatants.find((item) => keyOf(item) === key);
      return first ? [{ key, faction: first.faction, unknown: key === 'unknown', side: first.side, camp: first.camp, entries: lobbyEntries(state.combatants, (item) => keyOf(item) === key) }] : [];
    })
    .sort((a, b) => Number(a.unknown) - Number(b.unknown));
}

/** How many player characters want to flee, want to fight or have not chosen */
export function wishCounts(combatants: readonly Combatant[]): Record<'flee' | 'fight' | 'none', number> {
  const counts = { flee: 0, fight: 0, none: 0 };
  for (const item of combatants) if (item.kind === 'pc') counts[item.wish ?? 'none']++;
  return counts;
}

/** Who has no initiative yet, equal opponents under one name */
export const stillRolling = (combatants: readonly Combatant[]): string[] => lobbyEntries(combatants, (item) => item.initiative === null).map((entry) => entry.name);

/** Whether every member of the entry has an initiative */
export const entryReady = (entry: LobbyEntry) => entry.members.every((item) => item.initiative !== null);
