/**
 * Whose turn it is and what comes next (split from state.ts, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9): the order, the next turn
 * and the action a player may still take back. Pure.
 */
import type { ActionMark, Combatant, EncounterState } from './stateTypes';

const byInitiative = (a: Combatant, b: Combatant): number => {
  if (a.initiative === null || b.initiative === null) return a.initiative === null ? (b.initiative === null ? a.joined - b.joined : 1) : -1;
  return b.initiative - a.initiative || b.initMod - a.initMod || a.joined - b.joined;
};

/** Out of the fight for now: a defeated creature, a character that is dying or dead */
export const isDown = (item: Pick<Combatant, 'kind' | 'pc' | 'health'>): boolean => (item.kind === 'pc' ? !!item.pc && (item.pc.dying || item.pc.dead) : item.health === 'defeated');

/** Combatants in turn order */
export function turnOrder(combatants: readonly Combatant[], fixed: readonly string[]): Combatant[] {
  const sorted = [...combatants].sort(byInitiative);
  const pinned = fixed.map((pid) => combatants.find((item) => item.pid === pid)).filter((item): item is Combatant => item !== undefined && item.initiative !== null);
  if (pinned.length === 0) return sorted;
  const pinnedSet = new Set(pinned.map((item) => item.pid));
  const result = [...pinned];
  for (const item of sorted) {
    if (pinnedSet.has(item.pid)) continue;
    if (item.initiative === null) {
      result.push(item);
      continue;
    }
    // Before the first ranked combatant that would come after it
    const index = result.findIndex((other) => other.initiative === null || byInitiative(item, other) < 0);
    result.splice(index === -1 ? result.length : index, 0, item);
  }
  return result;
}

/** Quarries someone has held since the round before: at the end of this round they are caught (plan 20261221/05, phase 4) */
export function heldTooLong(state: EncounterState): string[] {
  const { track } = state;
  if (!track) return [];
  return track.runners.filter(({ pid, out }) => out === null && track.pursuits.some((pursuit) => pursuit.quarry.includes(pid)) && state.holds.some((hold) => hold.target === pid && hold.round < state.round)).map((runner) => runner.pid);
}

/** Who acts after `pid`, and in which round; the first in order when nobody acted yet */
export function nextTurn(state: EncounterState): { pid: string; round: number } | null {
  const ready = state.combatants.filter((item) => item.initiative !== null);
  if (ready.length === 0) return null;
  const index = state.turn ? ready.findIndex((item) => item.pid === state.turn) : -1;
  const first = Math.max(1, state.round);
  // From the current one to the end of the round, then the whole next round: whoever already acted is asked again there
  const order = [...(index === -1 ? ready.map((item) => ({ pid: item.pid, round: first })) : ready.slice(index + 1).map((item) => ({ pid: item.pid, round: state.round }))), ...(index === -1 ? [] : ready.map((item) => ({ pid: item.pid, round: state.round + 1 })))];
  // Whoever is away, out of the pursuit or already had its turn has none; without anyone left the plain order counts
  const caught = new Set(heldTooLong(state));
  const acts = ({ pid, round }: { pid: string; round: number }) => {
    const item = ready.find((entry) => entry.pid === pid);
    if (!item || (item.away && (item.arrives === null || item.arrives > round)) || item.acted === round) return false;
    const runner = state.track?.runners.find((entry) => entry.pid === pid);
    return !runner || (runner.out === null && runner.led !== round && !(round > state.round && caught.has(pid)));
  };
  return order.find(acts) ?? order[0];
}

/**
 * Whose turn ending this one starts: the next in order that can still act. A
 * defeated creature and a dead character are passed over, a dying one keeps
 * its turn for the death save. Where stored events are read, the plain order
 * (`nextTurn`) counts as well: fights from before hold it.
 */
export function turnAfter(state: EncounterState): { pid: string; round: number } | null {
  const plain = nextTurn(state);
  if (!plain) return plain;
  const over = state.combatants.filter((item) => (item.kind === 'pc' ? !!item.pc?.dead : item.health === 'defeated'));
  if (over.length === 0) return plain;
  const next = nextTurn({ ...state, combatants: state.combatants.map((item) => (over.includes(item) && item.pid !== state.turn ? { ...item, away: true } : item)) });
  return next && !over.some((item) => item.pid === next.pid) ? next : plain;
}

/** Whether a round begins after this turn, in either order */
export const opensRound = (state: EncounterState, round: number): boolean => [turnAfter(state), nextTurn(state)].some((next) => next?.round === round);

/**
 * The reader's combatant whose turn comes next while someone else acts
 * ("You're next", S7); null before the fight, while it ended, in a pursuit
 * or when the reader acts now or not next
 */
export function upNext(state: EncounterState, own: (item: Combatant) => boolean): Combatant | null {
  if (state.ended || state.turn === null || state.pursuit) return null;
  const current = state.combatants.find((item) => item.pid === state.turn);
  if (!current || own(current)) return null;
  const next = turnAfter(state);
  const item = next ? state.combatants.find((candidate) => candidate.pid === next.pid) : undefined;
  return item && own(item) && !item.gaveUp && !item.pc?.dead ? item : null;
}

/** The last event before the latest pause; 0 when the fight had none */
export const lastPause = (state: Pick<EncounterState, 'pauses'>): number => state.pauses.at(-1)?.seq ?? 0;

/**
 * The last action of the reader's own characters that may still be taken
 * back (S1): sent by the owner (not a DM role), taken in the turn that still
 * runs, and not corrected by a DM role since
 */
export function lastAction(state: EncounterState, own: (item: Combatant) => boolean): ActionMark | null {
  if (state.ended || state.turn === null) return null;
  const mark = state.actionMarks.findLast((entry) => {
    if (entry.withdrawn || entry.byDm) return false;
    const item = state.combatants.find((candidate) => candidate.pid === entry.pid);
    return !!item && own(item);
  });
  if (!mark || mark.seq <= Math.max(state.turnSeq, lastPause(state))) return null;
  return state.attacks.some((record) => mark.events.includes(record.seq) && record.original) ? null : mark;
}
