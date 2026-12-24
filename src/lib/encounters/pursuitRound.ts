/**
 * Closing a round of a pursuit (phase E6, house rule; split from state.ts, fix
 * plan documentation/20261223_audit_2a_fixplan.md, S9): Exhaustion, speed
 * bonus, the new lead and whether the quarry hides. The numbers come from
 * pursuit.ts. Pure.
 */
import { exhaustedSpeed, HIDE_FROM_LEAD, LEAD_MAX, leadChange, speedBonus } from './pursuit';
import { pursuitSide } from './pursuitState';
import type { Combatant, EncounterState, PursuitMoveRecord } from './stateTypes';

/** Exhaustion of a monster or NPC in the pursuit: its level before plus what the pursuit added (DM roles) */
export const pursuitExhaustion = (state: EncounterState, item: Combatant): number => (item.chase?.exhaustion ?? 0) + (state.pursuit?.exhaustion[item.pid] ?? 0);

/**
 * Speed bonus of a run (phase E6): 1 per 10 feet above the slowest mover of
 * the other side, after Exhaustion. Monsters and NPCs take their Speed from
 * the DM-only stats, player characters from their move; movers whose Speed
 * is unknown don't count.
 */
export function pursuitSpeedBonus(state: EncounterState, pid: string): number {
  const pursuit = state.pursuit;
  const item = state.combatants.find((other) => other.pid === pid);
  if (!pursuit || !item) return 0;
  const speedOf = (other: Combatant): number | null => {
    if (other.kind === 'pc') return pursuit.moves.find((move) => move.pid === other.pid)?.speed ?? null;
    return other.chase ? exhaustedSpeed(other.chase.speed, pursuitExhaustion(state, other)) : null;
  };
  const own = speedOf(item);
  const side = pursuitSide(state, item);
  if (own === null || !side) return 0;
  const others = state.combatants.filter((other) => { const otherSide = pursuitSide(state, other); return otherSide !== null && otherSide !== side; }).flatMap((other) => speedOf(other) ?? []);
  return speedBonus(own, others.length > 0 ? Math.min(...others) : null);
}

/**
 * DM roles close a pursuit round (phase E6): the best runs of both sides
 * (with the speed bonus) move the lead (an obstacle of the round before blocks pursuers below its
 * DC); a quarry that hides at or above the best passive Perception of the
 * pursuers escapes. Pursuer values come from the DM-only stats or, for
 * player characters, from their moves.
 */
export function closePursuitRound(state: EncounterState): { lead: number; hidden: boolean } | null {
  const pursuit = state.pursuit;
  if (!pursuit || pursuit.outcome) return null;
  const byPid = new Map(state.combatants.map((item) => [item.pid, item]));
  const sideOf = (pid: string) => {
    const item = byPid.get(pid);
    return item ? pursuitSide(state, item) : null;
  };
  const best = (values: number[]) => (values.length > 0 ? Math.max(...values) : 0);
  // The speed bonus counts for the lead; an obstacle is met by the roll alone
  const run = (move: PursuitMoveRecord) => move.total + pursuitSpeedBonus(state, move.pid);
  const quarryRun = best(pursuit.moves.filter((move) => move.move === 'run' && sideOf(move.pid) === 'quarry').map(run));
  const pursuerRun = best(
    pursuit.moves.filter((move) => move.move === 'run' && sideOf(move.pid) === 'pursuer' && (pursuit.obstacle === null || move.total >= pursuit.obstacle)).map(run),
  );
  const pursuers = state.combatants.filter((item) => pursuitSide(state, item) === 'pursuer');
  const perception = best(pursuers.map((item) => item.chase?.perception ?? pursuit.moves.find((move) => move.pid === item.pid)?.perception ?? 10));
  const hidden = pursuit.lead >= HIDE_FROM_LEAD && pursuit.moves.some((move) => move.move === 'hide' && sideOf(move.pid) === 'quarry' && move.total >= perception);
  const lead = Math.max(0, Math.min(LEAD_MAX, pursuit.lead + leadChange(quarryRun - pursuerRun)));
  return { lead, hidden };
}
