/**
 * Means of travel a campaign makes up itself, such as a griffon (plan 10,
 * step 1b): content of kind `travel_means`, one row each. DM roles write
 * them; until they let players choose one, its row is for DM roles only and
 * players learn nothing of it. Homebrew, so every view says so. Pure.
 */
import { paceIn, paceMilesPerHour, type Terrain } from '../../rules/srd521/travel';
import { isOneOf, isText, objectWith } from '../../validate';

export const MEANS_WAYS = ['land', 'water', 'air'] as const;
/** On land by the roads, on water by the waterways, in the air straight to the goal */
export type MeansWay = (typeof MEANS_WAYS)[number];

export interface TravelMeans {
  v: 1;
  name: string;
  way: MeansWay;
  /** Miles an hour */
  speed: number;
  /** Hours of travel a day */
  hours: number;
  /** Only on land: difficult terrain slows it as it slows walkers */
  slowed?: true;
}
/** Means as a journey is planned with them; `id` is the one of their row */
export interface OwnMeans extends TravelMeans {
  id: string;
}

export const MEANS_LIMITS = { name: 60, speed: { min: 0.1, max: 1000 }, hours: { min: 1, max: 24 } } as const;

const isWithin = (value: unknown, { min, max }: { min: number; max: number }): value is number => typeof value === 'number' && value >= min && value <= max;
export const isMeansSpeed = (value: unknown): value is number => isWithin(value, MEANS_LIMITS.speed);
export const isMeansHours = (value: unknown): value is number => isWithin(value, MEANS_LIMITS.hours);

export function parseTravelMeans(value: unknown): TravelMeans | null {
  const raw = objectWith(value, ['v', 'name', 'way', 'speed', 'hours', 'slowed']);
  if (raw?.v !== 1 || !isText(raw.name, MEANS_LIMITS.name) || raw.name.trim() === '' || !isOneOf(MEANS_WAYS, raw.way) || !isMeansSpeed(raw.speed) || !isMeansHours(raw.hours)) return null;
  if (raw.slowed !== undefined && (raw.slowed !== true || raw.way !== 'land')) return null;
  return { v: 1, name: raw.name, way: raw.way, speed: raw.speed, hours: raw.hours, ...(raw.slowed ? { slowed: true as const } : {}) };
}

/** Miles an hour in a terrain; as slow against its usual speed as a group at a Normal pace there */
export const meansSpeedIn = ({ speed, slowed }: Pick<TravelMeans, 'speed' | 'slowed'>, terrain: Terrain, goodRoad: boolean): number => (slowed ? (speed * paceMilesPerHour(paceIn(terrain, goodRoad, { pace: 'normal' }))) / paceMilesPerHour('normal') : speed);
