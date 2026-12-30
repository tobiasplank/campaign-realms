/**
 * How the painted road of the shared rest looks at an hour of the day (plan
 * 20261229_plan_shared_rest.md): the color that lies over the whole picture
 * (multiply), how many stars stand there and where sun and moon are. Hours
 * run from 0 to 24 and start again after midnight.
 */
type Color = readonly [number, number, number];

const LIGHT: readonly (readonly [number, Color])[] = [
  [0, [43, 56, 118]],
  [3.5, [43, 56, 118]],
  [4.5, [98, 84, 138]],
  [5.2, [150, 100, 132]],
  [6.1, [240, 164, 116]],
  [8, [255, 246, 230]],
  [12, [255, 255, 255]],
  [16, [255, 248, 232]],
  [18.2, [242, 164, 110]],
  [19.6, [150, 96, 132]],
  [21, [43, 56, 118]],
  [24, [43, 56, 118]],
];
const NIGHT: readonly (readonly [number, readonly [number]])[] = [
  [0, [1]],
  [3.6, [1]],
  [4.5, [0.6]],
  [5.6, [0]],
  [19.2, [0]],
  [21, [1]],
  [24, [1]],
];
const SUN = { rises: 5.4, sets: 19.2 } as const;
const MOON = { rises: 18.8, sets: 5.9 } as const;
/** Hours over which both come up and fade */
const EDGE = { sun: 0.6, moon: 0.8 } as const;

const wrap = (hours: number) => ((hours % 24) + 24) % 24;

function between(table: readonly (readonly [number, readonly number[]])[], hours: number): number[] {
  const at = wrap(hours);
  const next = Math.max(1, table.findIndex(([from]) => from >= at));
  const [[start, a], [end, b]] = [table[next - 1], table[next]];
  const share = (at - start) / (end - start);
  return a.map((value, index) => value + (b[index] - value) * share);
}

/** Color to lay over the picture, for `rgb()` */
export const lightAt = (hours: number): string => `rgb(${between(LIGHT, hours).map(Math.round).join(' ')})`;

/** 0 by day, 1 in the middle of the night */
export const nightAt = (hours: number): number => between(NIGHT, hours)[0];

export interface SkyPlace {
  /** Percent of the width and of the height */
  x: number;
  y: number;
  /** 0 while it is below the horizon */
  shown: number;
}

function onItsWay(hours: number, { rises, sets }: { rises: number; sets: number }, edge: number): SkyPlace {
  const length = wrap(sets - rises);
  const since = wrap(hours - rises);
  if (since > length) return { x: 50, y: 60, shown: 0 };
  const share = since / length;
  return { x: 14 + 72 * share, y: Math.max(16, 60 - 47 * Math.sin(share * Math.PI)), shown: Math.min(1, Math.min(since, length - since) / edge) };
}

export const sunAt = (hours: number): SkyPlace => onItsWay(hours, SUN, EDGE.sun);
export const moonAt = (hours: number): SkyPlace => onItsWay(hours, MOON, EDGE.moon);

/** Which of the two marks the present on the day's strip */
export const isNight = (hours: number): boolean => nightAt(hours) >= 0.3;

/** How long the passing time is shown: 1.5 s for an hour, 4 s from eight hours on */
export const passingMs = (minutes: number): number => Math.round(1500 + (2500 * (Math.min(480, Math.max(60, minutes)) - 60)) / 420);
