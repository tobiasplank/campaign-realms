/**
 * The factions of a prepared encounter as the first events of its fight (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1). A hidden
 * faction, its members and everything about its relations travel in `gm`
 * scope only (`[EVT-4]`); its members join as neutral and unknown, so their
 * side gives nothing away either.
 */
import type { OutgoingEvent } from './client';
import type { JoinedCombatant } from './eventTypes';
import { factionOf } from './factionDraft';
import type { Faction, PreparedFaction } from './factions';
import type { Launch } from './launch';
import type { EncounterPayload } from './prepared';
import type { EncounterSide } from './sides';

export interface FactionLaunch {
  /** Send them after the combatants joined */
  events: OutgoingEvent[];
  /** Members of hidden factions */
  secret: ReadonlySet<string>;
}

/** What everyone may read of a faction; one without a name takes its side's */
function shown(faction: PreparedFaction, sideNames: Record<EncounterSide, string>): Faction {
  const { id, name, tone, symbol, side, image, showSymbol } = faction;
  return { id, name: name ?? sideNames[side], tone, symbol, side, ...(image && !showSymbol ? { image } : {}) };
}

export function launchFactions(payload: Pick<EncounterPayload, 'participants' | 'factions' | 'relations'>, launch: Pick<Launch, 'members'>, sideNames: Record<EncounterSide, string>, reserve: ReadonlySet<string> = new Set()): FactionLaunch {
  const factions = payload.factions ?? [];
  if (factions.length === 0) return { events: [], secret: new Set() };
  const byKey = new Map(payload.participants.map((item) => [item.key, factionOf(factions, item)?.id]));
  const pidsOf = (id: string) => launch.members.filter((item) => byKey.get(item.key) === id).flatMap((item) => item.pids);
  const hidden = new Set(factions.filter((item) => item.hidden).map((item) => item.id));
  const events: OutgoingEvent[] = [];
  const relations = payload.relations ?? [];
  const add = (scope: 'all' | 'gm', list: readonly PreparedFaction[]) => {
    if (list.length === 0) return;
    const told = relations.filter((item) => (hidden.has(item.a) || hidden.has(item.b)) === (scope === 'gm'));
    events.push({ scope, event: { t: 'factions', factions: list.map((item) => shown(item, sideNames)), ...(told.length > 0 ? { relations: told } : {}) } });
    for (const item of list) {
      // Of secret reinforcements players don't read whose they are either
      const pids = pidsOf(item.id);
      for (const [to, of] of scope === 'gm' ? [[scope, pids] as const] : [[scope, pids.filter((pid) => !reserve.has(pid))] as const, ['gm', pids.filter((pid) => reserve.has(pid))] as const]) if (of.length > 0) events.push({ scope: to, event: { t: 'belong', faction: item.id, pids: of } });
    }
  };
  add('all', factions.filter((item) => !item.hidden));
  add('gm', factions.filter((item) => item.hidden));
  return { events, secret: new Set([...hidden].flatMap(pidsOf)) };
}

/** Members of hidden factions join without their side */
export const withoutSides = (combatants: readonly JoinedCombatant[], secret: ReadonlySet<string>): JoinedCombatant[] => combatants.map((item) => (secret.has(item.pid) ? { ...item, side: 'neutral' } : item));
