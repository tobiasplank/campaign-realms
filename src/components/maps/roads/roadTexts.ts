/** How roads and lengths of time are written in the tool "Roads" (plan 10) */
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapRoads';
import { formatLength } from '../../../lib/maps/drawing/measures';
import { milesAlong, type MapScale } from '../../../lib/maps/network/route';
import { vesselOf, type Means } from '../../../lib/maps/network/plan';
import type { RoadLine } from '../../../lib/maps/network/roads';
import { PACE_RULES, VESSEL_SPEED, type Pace } from '../../../lib/rules/srd521/travel';
import { formatMessage } from '../../../lib/ui/format';

const FEET_PER_MILE = 5280;
/** Nobody travels to the minute */
const STEP = 5;

export const roadName = ({ name, kind }: Pick<RoadLine, 'name' | 'kind'>, lang: Locale): string => name ?? getTranslations(lang).mapRoads.unnamed[kind];

export const milesText = (miles: number, lang: Locale): string => (miles < 1 ? formatLength(miles * FEET_PER_MILE, { value: 1, unit: 'ft' }, lang, 0) : formatLength(miles, { value: 1, unit: 'mi' }, lang));

export const roadMiles = ({ miles, points }: Pick<RoadLine, 'miles' | 'points'>, scale: MapScale | null): number | null => miles ?? (scale && milesAlong(scale, points));

export function timeText(time: number, lang: Locale): string {
  const { hours, minutes, hoursMinutes } = getTranslations(lang).mapRoads.route;
  const rounded = Math.max(STEP, Math.round(time / STEP) * STEP);
  const number = new Intl.NumberFormat(lang);
  const [whole, rest] = [Math.floor(rounded / 60), rounded % 60];
  return formatMessage(whole === 0 ? minutes : rest === 0 ? hours : hoursMinutes, { hours: number.format(whole), minutes: rest });
}

/** The way of a whole day, which nobody counts to the hundred metres */
export const dayText = (miles: number, lang: Locale): string => (miles < 10 ? milesText(miles, lang) : formatLength(miles, { value: 1, unit: 'mi' }, lang, 0));

/** How far somebody comes with it; `pace` counts for those who walk or ride */
export function meansDetail(means: Means, pace: Pace, lang: Locale): string {
  const t = getTranslations(lang).mapRoads.route;
  if (typeof means !== 'string') return formatMessage(t.ownDetail[means.way], { length: dayText(means.speed * means.hours, lang) });
  const vessel = vesselOf(means);
  return vessel ? formatMessage(t.perHour, { length: milesText(VESSEL_SPEED[vessel], lang) }) : formatMessage(t.perDay, { length: dayText(PACE_RULES[pace].milesPerDay, lang) });
}
