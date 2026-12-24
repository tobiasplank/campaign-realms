/**
 * End screen of an encounter (plan 20261215_plan_encounter_gui.md, G7):
 * what everyone reads once the DM ended the fight. Pure: derived from the
 * encounter state, the XP the ending DM's browser put into the end event,
 * and the XP split of the distribution (equal shares).
 */
import { shareAmount } from '../campaign/distribution';
import type { EncounterResult } from './events';
import type { Combatant, EncounterState } from './state';

export type CharacterOutcome = 'standing' | 'dying' | 'dead' | 'gaveUp';

export interface SummaryCharacter {
  combatant: Combatant;
  outcome: CharacterOutcome;
  /** Equal share of the encounter's XP, null when the XP is unknown */
  xp: number | null;
}

export interface EncounterSummary {
  title: string;
  result: EncounterResult | null;
  rounds: number;
  xp: number | null;
  characters: SummaryCharacter[];
  defeated: Combatant[];
  /** Opponents that got away in a pursuit */
  fled: Combatant[];
  /** Opponents still on their feet when the fight ended */
  remaining: Combatant[];
  /** The players' side got away in a pursuit */
  partyEscaped: boolean;
}

function outcomeOf(item: Combatant): CharacterOutcome {
  if (item.pc?.dead) return 'dead';
  if (item.pc?.dying) return 'dying';
  return item.gaveUp ? 'gaveUp' : 'standing';
}

export function summarize(state: EncounterState): EncounterSummary {
  const seen = new Set<string>();
  const pcs = state.combatants.filter((item) => {
    if (item.kind !== 'pc' || !item.characterId || seen.has(item.characterId)) return false;
    seen.add(item.characterId);
    return true;
  });
  const shares = state.xp === null ? null : shareAmount(state.xp, pcs.map((item) => item.pid), 'equal').shares;
  const opponents = state.combatants.filter((item) => item.side === 'enemies' && item.kind !== 'pc');
  const escaped = state.pursuit?.quarry === 'opponents' && state.pursuit.outcome === 'escaped';
  // Who a pursuit on the distance track let get away: the last fate counts
  const away = new Set<string>();
  for (const mark of state.chaseMarks) {
    if (mark.kind === 'end') for (const runner of mark.runners) if (runner.side === 'quarry') away[runner.fate === 'escaped' ? 'add' : 'delete'](runner.pid);
  }
  const party = state.combatants.filter((item) => item.camp === 'friend');
  const standing = opponents.filter((item) => item.health !== 'defeated');
  return {
    title: state.title,
    result: state.result,
    rounds: state.round,
    xp: state.xp,
    characters: pcs.map((combatant) => ({ combatant, outcome: outcomeOf(combatant), xp: shares ? (shares[combatant.pid] ?? 0) : null })),
    defeated: opponents.filter((item) => item.health === 'defeated'),
    fled: escaped ? standing : standing.filter((item) => away.has(item.pid)),
    remaining: escaped ? [] : standing.filter((item) => !away.has(item.pid)),
    partyEscaped: (state.pursuit?.quarry === 'players' && state.pursuit.outcome === 'escaped') || (party.length > 0 && party.every((item) => item.health === 'defeated' || away.has(item.pid)) && party.some((item) => away.has(item.pid))),
  };
}

/** Painting of the end screen (plan 20261220 phase 8): the party's flight, a defeat, a won field (a victory or opponents that ran) or a quiet field (no result) */
export function summaryPainting(summary: EncounterSummary): 'event-victory' | 'event-defeat' | 'event-escape' | 'event-ended' {
  if (summary.partyEscaped) return 'event-escape';
  if (summary.result === 'defeat') return 'event-defeat';
  if (summary.result === 'victory' || summary.fled.length > 0) return 'event-victory';
  return 'event-ended';
}
