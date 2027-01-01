/**
 * What a DM role has typed into the form of a means of travel, and how it
 * takes in what another one stored meanwhile (plan 10, step 1b): nothing the
 * other changed is lost, above all not that players may no longer choose it.
 * Pure.
 */
import type { Locale } from '../../../i18n';
import { lengthFrom, typedLength } from '../measure';
import type { MeansWay, TravelMeans } from './means';

export interface MeansDraft {
  name: string;
  way: MeansWay;
  slowed: boolean;
  /** In the units of the language */
  speed: number | null;
  hours: number | null;
  shared: boolean;
}
export interface SharedMeans {
  means: TravelMeans;
  shared: boolean;
}

export const NEW_MEANS: MeansDraft = { name: '', way: 'land', slowed: true, speed: null, hours: 8, shared: false };
const typedSpeed = (speed: number, lang: Locale) => typedLength({ value: speed, unit: 'mi' }, lang).typed;

export const draftOf = ({ means, shared }: SharedMeans, lang: Locale): MeansDraft => ({
  name: means.name,
  way: means.way,
  slowed: means.slowed === true,
  speed: typedSpeed(means.speed, lang),
  hours: means.hours,
  shared,
});

/** Miles an hour; a speed nobody touched stays as it was stored */
export const milesOf = ({ speed }: MeansDraft, before: SharedMeans | null, lang: Locale): number | null =>
  speed === null ? null : before && typedSpeed(before.means.speed, lang) === speed ? before.means.speed : (lengthFrom(speed, true, lang)?.value ?? null);

export const isSame = (a: SharedMeans, b: SharedMeans): boolean =>
  a.shared === b.shared && a.means.name === b.means.name && a.means.way === b.means.way && a.means.speed === b.means.speed && a.means.hours === b.means.hours && a.means.slowed === b.means.slowed;

/**
 * What the form is compared with once `newest` is found. What was `sent` from
 * here may have been stored although its answer got lost; with a further
 * state after it, only `sent` shows that the other DM changed it back.
 */
export function knownBefore<T extends SharedMeans & { handle: { revision: number } }>(before: T, newest: T, sent: SharedMeans | null): SharedMeans {
  return sent && (isSame(newest, sent) || newest.handle.revision > before.handle.revision + 1) ? sent : before;
}

/** The form after someone else stored `newest`: their changes count, except where this one was changed as well */
export function takenIn(draft: MeansDraft, before: SharedMeans, newest: SharedMeans, lang: Locale): MeansDraft {
  const [old, next] = [draftOf(before, lang), draftOf(newest, lang)];
  const pick = <K extends keyof MeansDraft>(key: K): MeansDraft[K] => (draft[key] === old[key] ? next[key] : draft[key]);
  return { name: pick('name'), way: pick('way'), slowed: pick('slowed'), speed: pick('speed'), hours: pick('hours'), shared: pick('shared') };
}
