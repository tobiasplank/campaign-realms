/**
 * Putting a fight on a map (plan 20261227_plan_map_figures.md, section 4.1):
 * who of a fight already stands on a map, who is still missing, and how those
 * come onto it. Read anew from the figures after every step, so nobody is
 * placed twice and "Undo" asks for the same ones again. For DM roles. Pure.
 */
import { isDown, type Combatant, type EncounterState } from '../../encounters/state';
import { hasOnly, isObject, isUuid } from '../../validate';
import { storeHandoff, takeHandoff, type HandoffStorage } from '../../ui/handoff';
import type { Size } from '../../srd/vocabulary';
import type { Figure, FigureOf } from './figure';

/** What the page of the fight hands to the map */
export interface FightToPlace {
  encounter: string;
  /** Opponents stay kept back until a DM role shows them */
  hidden: boolean;
}

const HANDOFF_MAX = 200;
const targetOf = (mapId: string) => `fight-on-map:${mapId}`;

export const handFight = (mapId: string, fight: FightToPlace, now?: number, store?: HandoffStorage): void => storeHandoff(targetOf(mapId), JSON.stringify(fight), HANDOFF_MAX, now, store);

export function takeFight(mapId: string, now?: number, store?: HandoffStorage): FightToPlace | null {
  const stored = takeHandoff(targetOf(mapId), HANDOFF_MAX, now, store);
  if (!stored) return null;
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return null;
  }
  if (!isObject(value) || !hasOnly(value, ['encounter', 'hidden'])) return null;
  const { encounter, hidden } = value;
  return isUuid(encounter) && typeof hidden === 'boolean' ? { encounter, hidden } : null;
}

export interface Lineup {
  /** Stand on the map already and keep their spot */
  here: readonly Combatant[];
  /** Still missing: opponents and neutral ones, and those on the side of the players' characters */
  foes: readonly Combatant[];
  party: readonly Combatant[];
  /** Their figure stands there as an NPC and becomes the fighter on the same spot */
  asNpc: readonly { who: Combatant; figure: Figure }[];
}

const figureOf = (encounter: string, { characterId, pid }: Combatant): FigureOf => (characterId ? { kind: 'character', id: characterId } : { kind: 'fighter', encounter, pid });

/** `figures`: all of the map, as DM roles read them. Who got away, is dead or defeated needs no place any more; somebody dying still does. */
export function lineupOn(encounter: string, { combatants }: Pick<EncounterState, 'combatants'>, figures: readonly Figure[]): Lineup {
  const characters = new Set(figures.flatMap(({ of }) => (of.kind === 'character' ? [of.id] : [])));
  const fighters = new Set(figures.flatMap(({ of }) => (of.kind === 'fighter' && of.encounter === encounter ? [of.pid] : [])));
  const taken = new Set<string>();
  const here: Combatant[] = [];
  const foes: Combatant[] = [];
  const party: Combatant[] = [];
  const asNpc: Lineup['asNpc'][number][] = [];
  for (const who of combatants) {
    if (who.characterId ? characters.has(who.characterId) : fighters.has(who.pid)) {
      here.push(who);
      continue;
    }
    if (who.away || (who.kind === 'pc' ? who.pc?.dead : isDown(who))) continue;
    const figure = who.npcId ? figures.find(({ id, of }) => of.kind === 'npc' && of.id === who.npcId && !taken.has(id)) : undefined;
    if (figure) {
      taken.add(figure.id);
      asNpc.push({ who, figure });
    } else if (who.kind === 'pc' || who.camp === 'friend') party.push(who);
    else foes.push(who);
  }
  return { here, foes, party, asNpc };
}

/** How one of them comes onto the map */
export interface Standing {
  of: FigureOf;
  size: Size;
  hidden: boolean;
}

/** Those hidden in the fight are always kept back, also where nobody asked for it */
export const standingOf = (encounter: string, who: Combatant, size: Size, hidden: boolean): Standing => ({ of: figureOf(encounter, who), size, hidden: hidden || who.hidden });

/** The next ones a DM role puts down, opponents first; null when nobody is missing */
export function nextToPlace({ encounter, hidden }: FightToPlace, { foes, party }: Lineup, sizeOf: (who: Combatant) => Size): { side: 'foes' | 'party'; who: Standing[] } | null {
  const side = foes.length > 0 ? 'foes' : 'party';
  const missing = side === 'foes' ? foes : party;
  return missing.length === 0 ? null : { side, who: missing.map((who) => standingOf(encounter, who, sizeOf(who), side === 'foes' && hidden)) };
}

/** The figures that take the place of NPCs, each where its NPC stands */
export const insteadOfNpcs = (encounter: string, { asNpc }: Lineup, mark: () => string): { drop: string[]; figures: Figure[] } => ({
  drop: asNpc.map(({ figure }) => figure.id),
  figures: asNpc.map(({ who, figure: { x, y, size, kept } }) => {
    const { of, hidden } = standingOf(encounter, who, size, kept === true);
    return { id: mark(), of, size, spot: mark(), x, y, ...(hidden ? { kept: true as const } : {}) };
  }),
});

/** Figures of the opponents of a fight, for clearing a map after it. Allies and neutral ones stay, characters anyway. */
export function foesOn(encounter: string, { combatants }: Pick<EncounterState, 'combatants'>, figures: readonly Figure[]): string[] {
  const staying = new Set(combatants.filter(({ camp }) => camp !== 'foe').map(({ pid }) => pid));
  return figures.flatMap(({ id, of }) => (of.kind === 'fighter' && of.encounter === encounter && !staying.has(of.pid) ? [id] : []));
}
