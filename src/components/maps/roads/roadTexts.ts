/** How roads and lengths of time are written in the tool "Roads" (plan 10) */
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapRoads';
import { formatLength } from '../../../lib/maps/drawing/measures';
import { milesAlong, type MapScale } from '../../../lib/maps/network/route';
import type { RoadLine } from '../../../lib/maps/network/roads';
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
