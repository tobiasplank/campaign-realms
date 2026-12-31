/**
 * Factions in the state of an encounter (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1): who they
 * are, who belongs to them and how they stand to each other. The same events
 * come for everyone or, while a faction is hidden, for DM roles only.
 * Changes the fold it is given.
 */
import type { FactionEvent } from './eventTypes';
import { FACTIONS_MAX, relationOf, withRelation } from './factions';
import { campsOf } from './factionState';
import { find, type Fold } from './fold';

export const isFactionEvent = (event: { t: string }): event is FactionEvent => event.t === 'factions' || event.t === 'belong' || event.t === 'relate';

/** `secret`: the event came in `gm` scope */
export function applyFactions(fold: Fold, event: FactionEvent, seq: number, secret: boolean): void {
  const { state } = fold;
  switch (event.t) {
    case 'factions': {
      // The first public ones open the fight; those that follow were hidden until now
      const opened = state.factions.some((item) => !item.hidden);
      for (const faction of event.factions) {
        const index = state.factions.findIndex((item) => item.id === faction.id);
        // What everyone knows doesn't become secret again
        if (secret && index >= 0 && !state.factions[index].hidden) continue;
        const next = { ...faction, hidden: secret };
        if (index >= 0) state.factions[index] = next;
        else if (state.factions.length < FACTIONS_MAX) state.factions.push(next);
        else continue;
        for (const item of [...state.combatants, ...state.reserve.map((entry) => entry.item)]) if (item.faction?.id === next.id) item.faction = next;
        if (!secret && opened) state.factionMarks.push({ seq, kind: 'reveal', faction: next.id, secret: false });
      }
      for (const entry of event.relations ?? []) state.relations = withRelation(state.relations, entry);
      break;
    }
    case 'belong': {
      const faction = state.factions.find((item) => item.id === event.faction);
      if (!faction) return;
      for (const pid of event.pids) {
        const item = find(fold, pid) ?? (secret ? state.reserve.find((entry) => entry.item.pid === pid)?.item : undefined);
        if (!item) continue;
        item.faction = faction;
        item.side = faction.side;
      }
      break;
    }
    case 'relate': {
      const a = state.factions.find((item) => item.id === event.a);
      const b = state.factions.find((item) => item.id === event.b);
      if (!a || !b || relationOf(state.relations, a, b) === event.relation) return;
      state.relations = withRelation(state.relations, { a: a.id, b: b.id, relation: event.relation });
      state.factionMarks.push({ seq, kind: 'relation', a: a.id, b: b.id, relation: event.relation, secret });
      break;
    }
  }
  campsOf(state);
}
