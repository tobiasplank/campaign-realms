/**
 * The closing step of a pursuit's round in the state of an encounter (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): after everyone's turn DM roles say who is out of sight,
 * those roll Dexterity (Stealth), and whoever beats the passive Perception of
 * its own pursuers escapes. The comparison comes from a DM role's browser,
 * because players never learn the numbers of creatures (`[EVT-4]`). Changes
 * the fold it is given.
 */
import { naturalOf, type RoundEndEvent, type SightEvent, type SlipEvent, type SlippedEvent } from './events';
import type { Fold } from './fold';
import { leaveRun } from './foldTrack';
import { escapeCandidates } from './pursuitState';
import type { ClosingState, SlipTry, TrackRunner } from './stateTypes';
import { nextTurn } from './turns';

export type ClosingEvent = RoundEndEvent | SightEvent | SlipEvent | SlippedEvent;

const tryOf = (closing: ClosingState, pid: string): SlipTry | undefined => closing.tries.find((entry) => entry.pid === pid);

/** Whether the event fits the closing step; who may send it is decided in foldPermissions.ts */
export function mayClose(fold: Fold, event: ClosingEvent): boolean {
  const { state } = fold;
  const closing = state.track?.closing ?? null;
  if (event.round !== state.round || state.turn === null) return false;
  if (event.t === 'roundend') return !closing && (nextTurn(state)?.round ?? 0) > state.round && (event.die !== undefined || (event.hidden === true && !!state.track?.surroundings) || escapeCandidates(state).length > 0);
  if (!closing) return false;
  switch (event.t) {
    case 'sight': {
      const candidates = escapeCandidates(state);
      return event.quarry.every(({ pid }) => candidates.includes(pid) || tryOf(closing, pid)?.outcome === 'escaped');
    }
    case 'slip':
      return event.rolls.every(({ pid }) => tryOf(closing, pid)?.outcome === 'open' && running(fold, pid));
    case 'slipped':
      return event.results.every(({ pid, roll }) => {
        const entry = tryOf(closing, pid);
        return entry?.outcome === 'rolled' && entry.slip?.seq === roll && running(fold, pid);
      });
  }
}

const runnerOf = (fold: Fold, pid: string): TrackRunner | undefined => fold.state.track?.runners.find((runner) => runner.pid === pid);
const running = (fold: Fold, pid: string): boolean => runnerOf(fold, pid)?.out === null;

/** Changes the closing step; `mayClose` has checked the event */
export function applyClosing(fold: Fold, event: ClosingEvent, seq: number): void {
  const { state } = fold;
  const { track } = state;
  if (!track) return;
  if (event.t === 'roundend') {
    track.closing = { seq, round: event.round, tries: [], ...(event.die !== undefined ? { die: event.die } : {}), ...(event.hidden ? { hidden: true } : {}) };
    return;
  }
  const { closing } = track;
  if (!closing) return;
  switch (event.t) {
    case 'sight':
      for (const entry of event.quarry) {
        const before = tryOf(closing, entry.pid);
        const runner = runnerOf(fold, entry.pid);
        // Asked again: the escape before doesn't count
        if (before?.outcome === 'escaped' && runner) Object.assign(runner, { out: null, fate: null });
        const fresh: SlipTry = { ...entry, slip: null, outcome: 'open' };
        closing.tries = before ? closing.tries.map((other) => (other === before ? fresh : other)) : [...closing.tries, fresh];
      }
      break;
    case 'slip':
      for (const { pid, mode, dice, mod } of event.rolls) {
        const entry = tryOf(closing, pid);
        if (!entry) continue;
        const natural = naturalOf(mode, dice);
        entry.slip = { seq, mode, natural, total: natural + mod };
        entry.outcome = 'rolled';
        state.chaseMarks.push({ seq, kind: 'slip', pid, mode, total: natural + mod });
      }
      break;
    case 'slipped':
      for (const { pid, escaped } of event.results) {
        const entry = tryOf(closing, pid);
        const runner = runnerOf(fold, pid);
        if (!entry || !runner) continue;
        entry.outcome = escaped ? 'escaped' : 'seen';
        if (escaped) leaveRun(fold, runner, 'escaped', seq);
        else state.chaseMarks.push({ seq, kind: 'seen', pid });
      }
      break;
  }
}
