/**
 * What became of the ends of a pursuit this window sent (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5): only the first end counts. An answer can get lost on the way although
 * the end was stored, so a sent end without an answer is recognised by its
 * author and its decision once the events are read again.
 */
import type { ChaseOffEvent, EncounterEvent } from './events';
import type { EncounterState } from './stateTypes';

/** What follows once the end counts: the encounter ends, with or without the way to the distribution */
export type AfterPursuit = 'end' | 'loot';

export interface SentEnd {
  event: ChaseOffEvent;
  after: AfterPursuit | null;
  /** Null when the answer was lost: stored or not, nobody knows yet */
  seq: number | null;
}

const decision = ({ fates = [], fight, arrives = [] }: ChaseOffEvent): string => JSON.stringify([fight ?? false, fates.map(({ pid, fate }) => `${pid} ${fate}`).sort(), arrives.map((entry) => entry.join(' ')).sort()]);

/**
 * `waiting` until the end was read; `counts` with what follows; `late` when
 * something else ended the pursuit. `from`: the last event read before the
 * first attempt, so earlier pursuits stay out of it.
 */
export function sentEndResult(sent: readonly SentEnd[], from: number, events: readonly EncounterEvent[], { chaseMarks }: Pick<EncounterState, 'chaseMarks'>, userId: string): 'waiting' | 'late' | { after: AfterPursuit | null } {
  const last = sent.at(-1);
  if (!last) return 'waiting';
  const mark = chaseMarks.find((item) => item.kind === 'end' && item.seq > from);
  if (!mark) return last.seq !== null && (events.at(-1)?.seq ?? 0) >= last.seq ? 'late' : 'waiting';
  if (mark.seq === last.seq) return { after: last.after };
  // An end without an answer counts when it says what was decided last
  const stored = events.find((item) => item.seq === mark.seq);
  const own = stored?.authorId === userId && stored.event.t === 'chaseoff' && decision(stored.event) === decision(last.event) && sent.some((item) => item.seq === null && decision(item.event) === decision(last.event));
  return own ? { after: last.after } : 'late';
}
