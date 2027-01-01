/**
 * A route laid out over the days of a journey (plan 10, phases 3 and 5): when
 * the group walks, when it stops for the night and where it is at any moment.
 * Minutes count from the departure; the calendar turns them into dates
 * (`addMinutes`). Pure.
 */
import { DAY_MINUTES } from '../../calendar';
import { TRAVEL_HOURS } from '../../rules/srd521/travel';
import type { Point } from '../grid';
import type { Route } from '../network/route';

export interface TravelDay {
  /** Minutes of travel a day; more than 8 hours risk Exhaustion, ships may go on for 24 */
  travel: number;
  /** Minutes of rest in the middle of a day, no part of the travel */
  pause: number;
}
export const USUAL_DAY: TravelDay = { travel: TRAVEL_HOURS * 60, pause: 0 };

export interface DayLeg {
  /** Minutes from the departure to where the group sets out and where it stops */
  from: number;
  to: number;
  /** Minutes of travel done before it, and with it */
  before: number;
  after: number;
  /** Minutes from the departure when the pause begins; null on days too short for one */
  pauseAt: number | null;
}

/**
 * The days of a way that takes `minutes` of travel. Every morning the group
 * sets out at the time of the day it first left. A day with a pause takes it
 * after half of its travel; a last day of less than half a day has none.
 */
export function layOut(minutes: number, { travel, pause }: TravelDay = USUAL_DAY): DayLeg[] {
  const perDay = Math.min(DAY_MINUTES, Math.max(1, travel));
  const rest = Math.min(pause, DAY_MINUTES - perDay);
  const days: DayLeg[] = [];
  for (let before = 0; before < minutes; before += perDay) {
    const from = days.length * DAY_MINUTES;
    const walked = Math.min(perDay, minutes - before);
    const pauses = rest > 0 && walked > perDay / 2;
    days.push({ from, to: from + walked + (pauses ? rest : 0), before, after: before + walked, pauseAt: pauses ? from + perDay / 2 : null });
  }
  return days;
}

/** Minutes of travel done at a moment of the journey; the way stands still at night and in the pause */
export function travelledAt(days: readonly DayLeg[], moment: number): number {
  const day = days.findLast(({ from }) => moment >= from);
  if (!day) return 0;
  const gone = Math.min(moment, day.to) - day.from;
  if (day.pauseAt === null) return day.before + gone;
  const first = day.pauseAt - day.from;
  const pause = day.to - day.from - (day.after - day.before);
  return day.before + Math.min(gone, first) + Math.max(0, gone - first - pause);
}

/** The first moment at which so many minutes of travel are done; null when the way is shorter */
export function momentOf(days: readonly DayLeg[], travelled: number): number | null {
  const day = days.find(({ after }) => travelled <= after);
  if (!day) return null;
  const gone = Math.max(0, travelled) - day.before;
  const first = day.pauseAt === null ? Infinity : day.pauseAt - day.from;
  return day.from + gone + (gone > first ? day.to - day.from - (day.after - day.before) : 0);
}

export interface RoutePlace {
  point: Point;
  miles: number;
  /** Number of the section */
  section: number;
}

/** Where on the way the group is after so many minutes of travel, and how far it came */
export function placeOn({ sections }: Route, travelled: number): RoutePlace | null {
  let [minutes, miles] = [Math.max(0, travelled), 0];
  for (const [index, section] of sections.entries()) {
    if (minutes <= section.minutes || index === sections.length - 1) {
      const share = section.minutes === 0 ? 1 : Math.min(1, minutes / section.minutes);
      return { point: pointAt(section.points, share), miles: miles + section.miles * share, section: index };
    }
    minutes -= section.minutes;
    miles += section.miles;
  }
  return null;
}

/** The point at a share of a line's length. On a map with uneven cells the share is off by a hair, which nobody sees. */
export function pointAt(points: readonly Point[], share: number): Point {
  const lengths = points.slice(1).map((point, index) => Math.hypot(point.x - points[index].x, point.y - points[index].y));
  let left = lengths.reduce((sum, length) => sum + length, 0) * share;
  for (const [index, length] of lengths.entries()) {
    if (left <= length && length > 0) {
      const part = left / length;
      return { x: points[index].x + (points[index + 1].x - points[index].x) * part, y: points[index].y + (points[index + 1].y - points[index].y) * part };
    }
    left -= length;
  }
  return points[points.length - 1];
}
