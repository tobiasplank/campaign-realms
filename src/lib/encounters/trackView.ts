/**
 * What the picture of a pursuit shows (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4): who runs where, equal creatures as one figure, and the places of the
 * figures on a track of a given width. Pure; the views only draw it.
 */
import { pursuitStanding } from './pursuitState';
import type { Combatant, EncounterState, TrackRunner } from './stateTypes';

export type TrackRole = 'quarry' | 'pursuer';

export const roleOn = (state: Pick<EncounterState, 'track'>, pid: string): TrackRole | null =>
  state.track?.pursuits.some((pursuit) => pursuit.quarry.includes(pid)) ? 'quarry' : state.track?.pursuits.some((pursuit) => pursuit.pursuers.includes(pid)) ? 'pursuer' : null;

/** Runners that move as one figure, the first of them in the order of the fight */
export interface TrackFigure {
  members: Combatant[];
  runner: TrackRunner;
  /** Null: it stands at the side of the way and takes no part */
  role: TrackRole | null;
  /** Pursuers: feet behind the closest quarry, negative when they are ahead of it; null for quarries and when nobody flees any more */
  behind: number | null;
  /** Someone holds it */
  held: boolean;
  /** The pursuer closest to a quarry */
  front: boolean;
}

/** `Goblin 3` is the third of the goblins; names without a number stand for themselves */
export const numbered = (name: string): { stem: string; number: number } | null => {
  const match = /^(.+?) (\d{1,3})$/.exec(name);
  return match ? { stem: match[1], number: Number(match[2]) } : null;
};

/** Everyone still running, grouped where equal creatures run side by side */
export function trackFigures(state: EncounterState): TrackFigure[] {
  const { track } = state;
  if (!track) return [];
  const standings = track.pursuits.flatMap((pursuit) => pursuitStanding(state, pursuit) ?? []);
  const fronts = new Set(standings.flatMap((standing) => standing.front?.pid ?? []));
  const figures = new Map<string, TrackFigure>();
  const place = (quarries: readonly TrackRunner[]) =>
    (runner: TrackRunner, role: TrackRole | null) => {
      const item = state.combatants.find((entry) => entry.pid === runner.pid);
      if (!item || item.away) return;
      const held = state.holds.some((hold) => hold.target === item.pid);
      const holds = state.holds.some((hold) => hold.by === item.pid);
      const stem = item.kind === 'monster' && !item.hidden && !held && !holds ? numbered(item.name)?.stem : undefined;
      const key = stem === undefined ? item.pid : [stem, role, runner.position, runner.sprints, runner.breath].join('|');
      const known = figures.get(key);
      if (known) {
        if (!known.members.includes(item)) known.members.push(item);
        known.front ||= fronts.has(item.pid);
        return;
      }
      const closest = role !== 'pursuer' ? null : quarries.reduce<number | null>((best, { position }) => (best === null || Math.abs(position - runner.position) < Math.abs(best) ? position - runner.position : best), null);
      figures.set(key, { members: [item], runner, role, behind: closest, held, front: fronts.has(item.pid) });
    };
  for (const standing of standings) {
    const quarries = standing.quarry.map(({ runner }) => runner);
    const add = place(quarries);
    for (const runner of quarries) add(runner, 'quarry');
    for (const runner of standing.pursuers) add(runner, 'pursuer');
  }
  for (const runner of track.runners) if (runner.out === null && roleOn(state, runner.pid) === null) place([])(runner, null);
  return [...figures.values()].sort((a, b) => b.runner.position - a.runner.position);
}

/** The numbers of a figure's members, for its name: `from` to `to` when none is missing between them */
export function figureNumbers(members: readonly Pick<Combatant, 'name'>[]): { stem: string; numbers: number[]; range: boolean } | null {
  const parts = members.flatMap((item) => numbered(item.name) ?? []);
  if (parts.length < 2) return null;
  const numbers = parts.map((part) => part.number).sort((a, b) => a - b);
  return { stem: parts[0].stem, numbers, range: numbers.length > 2 && numbers.every((value, index) => index === 0 || value === numbers[index - 1] + 1) };
}

/** Least feet the width stands for, so a close race doesn't look far apart */
const SPAN_MIN = 45;

export interface TrackLayout {
  /** Place of each figure from the left, and its row from the bottom, in the order given */
  places: { x: number; lane: number }[];
  lanes: number;
  /** Every distance someone stands at, from the back to the front */
  spots: { x: number; feet: number }[];
  at: (position: number) => number;
}

/** Front runners stand at the right; whoever would cover someone moves up a row */
export function layoutTrack(positions: readonly number[], width: number, figureWidth: number): TrackLayout {
  const front = Math.max(...positions);
  const span = Math.max(front - Math.min(...positions), SPAN_MIN);
  const at = (position: number) => width - figureWidth / 2 - ((front - position) / span) * Math.max(0, width - figureWidth);
  const rows: number[][] = [];
  const places = positions.map((position) => {
    const x = at(position);
    let lane = 0;
    while (rows[lane]?.some((other) => Math.abs(other - x) < figureWidth + 2)) lane++;
    (rows[lane] ??= []).push(x);
    return { x, lane };
  });
  return { places, lanes: rows.length, spots: [...new Set(positions)].sort((a, b) => a - b).map((feet) => ({ x: at(feet), feet })), at };
}

/** Height of a figure's picture, below which its words begin */
const PICTURE = 50;
/** Room between the line and the words beside it */
const CLEAR = 6;

/** The pieces of an upright line at `x`, from the top: it leaves out the words of figures it would touch */
export function lineBeside({ places, lanes }: Pick<TrackLayout, 'places' | 'lanes'>, x: number, size: { width: number; height: number }): { top: number; height: number }[] {
  const words = places.filter((place) => Math.abs(place.x - x) < size.width / 2 + CLEAR).map((place) => (lanes - 1 - place.lane) * size.height + PICTURE);
  const pieces: { top: number; height: number }[] = [];
  let top = 0;
  for (const start of [...new Set(words)].sort((a, b) => a - b)) {
    if (start > top) pieces.push({ top, height: start - top });
    top = start - PICTURE + size.height;
  }
  if (top < lanes * size.height) pieces.push({ top, height: lanes * size.height - top });
  return pieces;
}

/** Where a quarry stops being close enough to be seen at all times: the feet it needs, behind the last of the quarries */
export function hidingLine(state: EncounterState, figures: readonly TrackFigure[]): number | null {
  const quarries = figures.filter((figure) => figure.role === 'quarry');
  return state.track && quarries.length > 0 ? Math.min(...quarries.map((figure) => figure.runner.position)) - state.track.rules.escapeFeet : null;
}
