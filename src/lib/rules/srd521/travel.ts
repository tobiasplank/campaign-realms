/**
 * Travelling over land and water (SRD 5.2.1, "Travel Pace" in Playing the
 * Game and the Gameplay Toolbox, "Large Vehicles" in Equipment; plan 10,
 * section 2). Distances are miles, displays convert them.
 *
 * The SRD's hour and day don't match: eight hours at 2 miles would be 16
 * miles, its table says 18. Everything here counts with an eighth of the
 * day, so half a day is half of a day's way and a longer way never takes
 * less time than a shorter one. Pure.
 */

export const PACES = ['slow', 'normal', 'fast'] as const;
export type Pace = (typeof PACES)[number];

/** Hours of travel a day without risking Exhaustion */
export const TRAVEL_HOURS = 8;

/** Miles of a day (8 hours), and what the pace does to the travellers' checks */
export const PACE_RULES: Readonly<Record<Pace, { milesPerDay: number; perception: 'advantage' | 'disadvantage' | null; stealth: 'disadvantage' | null }>> = {
  slow: { milesPerDay: 18, perception: 'advantage', stealth: null },
  normal: { milesPerDay: 24, perception: null, stealth: 'disadvantage' },
  fast: { milesPerDay: 30, perception: 'disadvantage', stealth: 'disadvantage' },
};

export const TERRAINS = ['arctic', 'coastal', 'desert', 'forest', 'grassland', 'hill', 'mountain', 'swamp', 'underdark', 'urban'] as const;
export type Terrain = (typeof TERRAINS)[number];

interface TerrainRules {
  maxPace: Pace;
  foragingDc: number;
  navigationDc: number;
  searchDc: number;
}

/** "Travel Terrain" */
export const TERRAIN_RULES: Readonly<Record<Terrain | 'waterborne', Omit<TerrainRules, 'maxPace'> & { maxPace: Pace | null }>> & Readonly<Record<Terrain, TerrainRules>> = {
  arctic: { maxPace: 'fast', foragingDc: 20, navigationDc: 10, searchDc: 10 },
  coastal: { maxPace: 'normal', foragingDc: 10, navigationDc: 5, searchDc: 15 },
  desert: { maxPace: 'normal', foragingDc: 20, navigationDc: 10, searchDc: 10 },
  forest: { maxPace: 'normal', foragingDc: 10, navigationDc: 15, searchDc: 15 },
  grassland: { maxPace: 'fast', foragingDc: 15, navigationDc: 5, searchDc: 15 },
  hill: { maxPace: 'normal', foragingDc: 15, navigationDc: 10, searchDc: 15 },
  mountain: { maxPace: 'slow', foragingDc: 20, navigationDc: 15, searchDc: 20 },
  swamp: { maxPace: 'slow', foragingDc: 10, navigationDc: 15, searchDc: 20 },
  underdark: { maxPace: 'normal', foragingDc: 20, navigationDc: 10, searchDc: 20 },
  urban: { maxPace: 'normal', foragingDc: 20, navigationDc: 15, searchDc: 15 },
  // The vessel decides
  waterborne: { maxPace: null, foragingDc: 15, navigationDc: 10, searchDc: 15 },
};

/** What decides how fast a group walks or rides */
export interface GroupPace {
  /** What the group wants */
  pace: Pace;
  /** Someone's Speed is reduced to half or less of normal */
  slowed?: boolean;
  /** Skis and the like, without which nobody keeps up a Fast pace in the Arctic */
  coldGear?: boolean;
}

const lower = (a: Pace, b: Pace): Pace => (PACES.indexOf(a) < PACES.indexOf(b) ? a : b);

/** The pace a group really keeps in a terrain; a good road raises the limit by one step */
export function paceIn(terrain: Terrain, goodRoad: boolean, { pace, slowed, coldGear }: GroupPace): Pace {
  if (slowed) return 'slow';
  const limit = terrain === 'arctic' && !coldGear ? 'normal' : TERRAIN_RULES[terrain].maxPace;
  return lower(pace, goodRoad ? (PACES[PACES.indexOf(limit) + 1] ?? limit) : limit);
}

/** Miles of one hour at a pace, as an eighth of the day */
export const paceMilesPerHour = (pace: Pace): number => PACE_RULES[pace].milesPerDay / TRAVEL_HOURS;

/**
 * Miles of one hour for a group that travels by spell or magic item at this
 * Speed (feet) and minds no terrain: "Special Movement"
 */
export function specialMilesPerHour(speed: number, pace: Pace): number {
  const day = (speed / 10) * TRAVEL_HOURS;
  if (pace === 'normal') return day / TRAVEL_HOURS;
  // Thirds as whole numbers: 72 x 4/3 must stay 96
  return Math.floor((day * (pace === 'fast' ? 4 : 2)) / 3) / TRAVEL_HOURS;
}

export const VESSELS = ['rowboat', 'keelboat', 'sailing_ship', 'warship', 'longship', 'galley', 'airship'] as const;
export type Vessel = (typeof VESSELS)[number];

/** "Airborne and Waterborne Vehicles": miles per hour */
export const VESSEL_SPEED: Readonly<Record<Vessel, number>> = { rowboat: 1.5, keelboat: 1, sailing_ship: 2, warship: 2.5, longship: 3, galley: 4, airship: 8 };
/** Miles per hour of a usual river */
export const USUAL_CURRENT = 3;

/**
 * Miles of one hour on board; null where the vessel can't go: Rowboats and
 * Keelboats aren't rowed against a current. `current`: miles per hour, above
 * 0 downstream, below 0 upstream. A ship's way upstream is the DM's to
 * decide, the SRD only knows the boats': here it loses the current.
 */
export function vesselMilesPerHour(vessel: Vessel, { current = 0, headwind = false }: { current?: number; headwind?: boolean } = {}): number | null {
  if (vessel === 'airship') return VESSEL_SPEED.airship;
  const boat = vessel === 'rowboat' || vessel === 'keelboat';
  if (boat && current < 0) return null;
  const speed = VESSEL_SPEED[vessel] * (headwind && !boat ? 0.5 : 1) + current;
  return speed > 0 ? speed : null;
}

/** DC of the Constitution save at the end of the `hour`th hour of a day's travel; null while nobody has to save */
export const extendedTravelDc = (hour: number): number | null => (hour > TRAVEL_HOURS ? 10 + (hour - TRAVEL_HOURS) : null);
