/**
 * Complications in the state of an encounter (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4, release 2; house rule): what DM roles put in the way before a round,
 * own ideas and their answers, what a quarry throws behind it, and what the
 * rolls of a run come to. Changes the fold it is given.
 */
import { damageTotal, naturalOf, type RunEntry } from './events';
import type { ComplicationEvents } from './complicationEvents';
import { hurdlesOf, lostFeet, TABLE_ENTRIES } from './complications';
import { changeCreatureHp, damaged, find, owe, spend, type Fold } from './fold';
import type { PastRecord } from './stateTypes';
import { nextTurn } from './turns';

/** Whether the event fits the pursuit; who may send it is decided in foldPermissions.ts */
export function mayComplicate(fold: Fold, event: ComplicationEvents): boolean {
  const { state } = fold;
  const { track } = state;
  if (!track) return false;
  switch (event.t) {
    case 'complication':
      // Before the round it is for; until then a DM role may choose again
      return event.round > state.round && nextTurn(state)?.round === event.round;
    case 'idea':
    case 'ideaanswer': {
      if (event.round !== state.round || !hurdlesOf(state, event.pid).some((open) => open.hurdle === 'scene')) return false;
      const idea = track.complication?.ideas.find((entry) => entry.pid === event.pid);
      return event.t === 'ideaanswer' ? !!idea && idea.answer === null : !idea || idea.answer === 'no';
    }
    case 'obstruct': {
      const runner = track.runners.find((entry) => entry.pid === event.pid);
      const hunted = track.pursuits.some((pursuit) => pursuit.quarry.includes(event.pid) && pursuit.pursuers.length > 0);
      return !!runner && runner.out === null && hunted && state.turn === event.pid && !track.closing && !find(fold, event.pid)?.spent.includes('action');
    }
  }
}

/** Players only say that the way is free: what stands in it comes from DM roles */
export const isFreeWay = (event: ComplicationEvents): boolean => event.t === 'complication' && event.entry === undefined && event.die !== undefined && event.die > TABLE_ENTRIES;

export function applyComplication(fold: Fold, event: ComplicationEvents, seq: number): void {
  const { state } = fold;
  const { track } = state;
  if (!track) return;
  switch (event.t) {
    case 'complication': {
      const before = track.complication?.round === event.round ? track.complication : null;
      // Chosen again before the round began: the first choice wasn't used
      const used = before?.entry?.id ? track.used.filter((id) => id !== before.entry?.id) : track.used;
      track.used = event.entry?.id && !used.includes(event.entry.id) ? [...used, event.entry.id] : used;
      track.complication = { round: event.round, die: event.die ?? null, entry: event.entry ?? null, ideas: [] };
      if (before) state.chaseMarks = state.chaseMarks.filter((mark) => !(mark.kind === 'complication' && mark.round === event.round));
      // A free way is no news
      if (event.entry) state.chaseMarks.push({ seq, kind: 'complication', round: event.round, entry: event.entry });
      break;
    }
    case 'idea': {
      const { complication } = track;
      if (complication) complication.ideas = [...complication.ideas.filter((idea) => idea.pid !== event.pid), { seq, pid: event.pid, text: event.text, answer: null }];
      break;
    }
    case 'ideaanswer': {
      const idea = track.complication?.ideas.find((entry) => entry.pid === event.pid);
      if (idea) idea.answer = event.free ? 'free' : (event.way ?? 'no');
      break;
    }
    case 'obstruct': {
      const runner = track.runners.find((entry) => entry.pid === event.pid);
      if (!runner) break;
      track.thrown.push({ seq, by: event.pid, round: state.round, at: runner.position });
      spend(fold, event.pid, undefined);
      state.chaseMarks.push({ seq, kind: 'obstruct', pid: event.pid });
      break;
    }
  }
}

const totalOf = ({ mode, dice, mod }: Pick<NonNullable<RunEntry['past']>[number], 'mode' | 'dice' | 'mod'>): number => naturalOf(mode, dice) + mod;

/** A run that moves rolls for everything that stands in its way, and for nothing else; damage is rolled exactly on a failure */
export function pastFits(fold: Fold, run: RunEntry): boolean {
  const open = run.feet > 0 ? hurdlesOf(fold.state, run.pid) : [];
  const past = run.past ?? [];
  if (open.length !== past.length) return false;
  return open.every(({ hurdle, ways, damage }) => {
    const entry = past.find((item) => item.hurdle === hurdle);
    const way = entry && ways[entry.way];
    if (!entry || !way) return false;
    const harmed = damage !== undefined && totalOf(entry) < way.dc;
    return harmed ? entry.harm?.formula === damage : entry.harm === undefined;
  });
}

/** An Opportunity Attack from the side of the way: one for a run, with a Reaction that is left. Two windows of DM roles may both send it */
export function mayStrike(fold: Fold, { pid, target, run }: { pid: string; target: string; run: number }): boolean {
  const { track, attacks } = fold.state;
  const ran = track?.runs.some((record) => record.seq === run && record.pid === target);
  return !!ran && !find(fold, pid)?.spent.includes('reaction') && !attacks.some((attack) => attack.run === run && attack.pid === pid && attack.target === target && !attack.withdrawn);
}

/** What the rolls come to; `feet`: the way of the turn with its push. The damage counts with the run, so it comes exactly once; hit points of creatures change only where DM roles read */
export function applyPast(fold: Fold, run: RunEntry, feet: number, seq: number): { records: PastRecord[]; lost: number } {
  const item = find(fold, run.pid);
  const open = hurdlesOf(fold.state, run.pid);
  let loss = 0;
  const records = (run.past ?? []).flatMap((entry): PastRecord[] => {
    const hurdle = open.find((other) => other.hurdle === entry.hurdle);
    const way = hurdle?.ways[entry.way];
    if (!hurdle || !way) return [];
    const total = totalOf(entry);
    const success = total >= way.dc;
    if (!success) loss += hurdle.loss;
    const harm = entry.harm ? damageTotal({ damage: entry.harm }) : 0;
    if (harm > 0 && item) {
      if (item.kind === 'pc') owe(fold, item, seq, { change: 'damage', amount: harm, critical: false });
      else changeCreatureHp(fold, item, 'damage', harm, seq);
      damaged(fold, item, harm, seq);
    }
    return [{ hurdle: entry.hurdle, way, total, success, ...(harm > 0 ? { harm } : {}) }];
  });
  return { records, lost: lostFeet(feet, loss) };
}
