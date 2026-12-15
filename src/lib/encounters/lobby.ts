/**
 * The lobby's line-up (plan 20261215_plan_encounter_gui.md, G7): player
 * characters stand alone, monsters and NPCs of the same kind, side, picture
 * and name share one line with their count ("Wolf 3x"). Launch numbers
 * equal combatants ("Wolf 1", "Wolf 2"), so the number is taken off the name
 * here; players see the same public fields as DM roles, so both group alike.
 */
import { campOf, type Camp } from './prepared';
import type { Combatant } from './state';

export interface LobbyEntry {
  key: string;
  /** The shown name, without the launch number of grouped combatants */
  name: string;
  members: Combatant[];
}

const NUMBERED = / \d+$/;

export function lobbyEntries(combatants: readonly Combatant[], camp: Camp): LobbyEntry[] {
  const entries: LobbyEntry[] = [];
  const byKey = new Map<string, LobbyEntry>();
  for (const item of combatants) {
    if (campOf(item.side) !== camp) continue;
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

/** Whether every member of the entry has an initiative */
export const entryReady = (entry: LobbyEntry) => entry.members.every((item) => item.initiative !== null);
