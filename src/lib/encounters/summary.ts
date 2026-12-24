/**
 * End screen of an encounter (plan 20261215_plan_encounter_gui.md, G7):
 * what everyone reads once the DM ended the fight. Pure: derived from the
 * encounter state, the XP the ending DM's browser put into the end event,
 * and the XP split of the distribution (equal shares).
 */
import { shareAmount } from '../campaign/distribution';
import type { EncounterResult } from './events';
import type { ChaseEnd, Combatant, EncounterState } from './state';

export type CharacterOutcome = 'standing' | 'dying' | 'dead' | 'gaveUp' | NonNullable<ChaseEnd['fate']>;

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
  /** How the pursuits of the fight ended for everyone on the track; empty without one */
  chase: { combatant: Combatant; end: ChaseEnd }[];
}

/** How the pursuits on the distance track ended for everyone: the last one counts */
export function chaseEnds(state: Pick<EncounterState, 'chaseMarks'>): Map<string, ChaseEnd> {
  return new Map(state.chaseMarks.flatMap((mark) => (mark.kind === 'end' ? mark.runners.map((runner) => [runner.pid, runner] as const) : [])));
}

/** How a character came out of the fight; on their feet, how a pursuit ended for them says more */
function outcomeOf(item: Combatant, end: ChaseEnd | undefined): CharacterOutcome {
  if (item.pc?.dead) return 'dead';
  if (item.pc?.dying) return 'dying';
  return item.gaveUp ? 'gaveUp' : (end?.fate ?? 'standing');
}

export function summarize(state: EncounterState): EncounterSummary {
  // Whoever escaped was away from the fight; its end shows everyone alike
  const combatants = state.combatants.map((item) => (item.away ? { ...item, away: false } : item));
  const seen = new Set<string>();
  const pcs = combatants.filter((item) => {
    if (item.kind !== 'pc' || !item.characterId || seen.has(item.characterId)) return false;
    seen.add(item.characterId);
    return true;
  });
  const shares = state.xp === null ? null : shareAmount(state.xp, pcs.map((item) => item.pid), 'equal').shares;
  const opponents = combatants.filter((item) => item.side === 'enemies' && item.kind !== 'pc');
  const escaped = state.pursuit?.quarry === 'opponents' && state.pursuit.outcome === 'escaped';
  const ends = chaseEnds(state);
  // Who a pursuit on the distance track let get away
  const away = new Set([...ends.values()].filter((end) => end.side === 'quarry' && end.fate === 'escaped').map((end) => end.pid));
  const party = combatants.filter((item) => item.camp === 'friend');
  const standing = opponents.filter((item) => item.health !== 'defeated');
  return {
    title: state.title,
    result: state.result,
    rounds: state.round,
    xp: state.xp,
    characters: pcs.map((combatant) => ({ combatant, outcome: outcomeOf(combatant, ends.get(combatant.pid)), xp: shares ? (shares[combatant.pid] ?? 0) : null })),
    defeated: opponents.filter((item) => item.health === 'defeated'),
    fled: escaped ? standing : standing.filter((item) => away.has(item.pid)),
    remaining: escaped ? [] : standing.filter((item) => !away.has(item.pid)),
    chase: combatants.flatMap((combatant) => {
      const end = ends.get(combatant.pid);
      return end ? [{ combatant, end }] : [];
    }),
    partyEscaped: (state.pursuit?.quarry === 'players' && state.pursuit.outcome === 'escaped') || (party.length > 0 && party.every((item) => item.health === 'defeated' || away.has(item.pid)) && party.some((item) => away.has(item.pid))),
  };
}

/** Who got away in a pursuit on the distance track */
export const escapedOf = (summary: Pick<EncounterSummary, 'chase'>): Combatant[] => summary.chase.filter(({ end }) => end.side === 'quarry' && end.fate === 'escaped').map(({ combatant }) => combatant);

/** Characters caught in a pursuit; opponents the party caught are none of them */
export const caughtOf = (summary: Pick<EncounterSummary, 'chase'>): Combatant[] => summary.chase.filter(({ combatant, end }) => combatant.kind === 'pc' && end.side === 'quarry' && end.fate === 'caught').map(({ combatant }) => combatant);

/** Who hunted the caught characters; other pursuits of the fight don't count */
export function captorsOf(summary: Pick<EncounterSummary, 'chase'>): Combatant[] {
  const caught = new Set(caughtOf(summary).map((item) => item.pid));
  const by = new Set(summary.chase.flatMap(({ end }) => (caught.has(end.pid) ? (end.by ?? []) : [])));
  return summary.chase.filter(({ combatant }) => by.has(combatant.pid)).map(({ combatant }) => combatant);
}

/** Whether the capture is what the fight ended with: characters caught without a result and nobody away, or a defeat that caught everyone */
export function endedCaught(summary: EncounterSummary): boolean {
  const caught = caughtOf(summary).length;
  if (caught === 0 || summary.partyEscaped) return false;
  return summary.result === null ? escapedOf(summary).length === 0 : summary.result === 'defeat' && summary.characters.every((item) => item.outcome === 'caught');
}

/**
 * Painting of the end screen (plan 20261220 phase 8): the party's flight,
 * characters in chains (`chains`: they fit, see `chains.ts`), a defeat, a won
 * field (a victory or opponents that ran) or a quiet field (no result)
 */
export function summaryPainting(summary: EncounterSummary, chains: boolean): 'event-victory' | 'event-defeat' | 'event-escape' | 'event-caught' | 'event-ended' {
  if (summary.partyEscaped || (summary.result === null && escapedOf(summary).length > 0)) return 'event-escape';
  if (chains && endedCaught(summary)) return 'event-caught';
  if (summary.result === 'defeat') return 'event-defeat';
  if (summary.result === 'victory' || summary.fled.length > 0) return 'event-victory';
  return 'event-ended';
}
