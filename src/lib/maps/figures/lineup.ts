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
import type { FigureChange } from './changes';
import { sameOne, type Figure, type FigureOf } from './figure';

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

/** The NPC a figure stands for, also one left from a fight before */
const npcOf = ({ of, npc }: Figure): string | null => (of.kind === 'npc' ? of.id : (npc ?? null));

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
    const figure = who.npcId ? figures.find((other) => npcOf(other) === who.npcId && !taken.has(other.id)) : undefined;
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
export const insteadOfNpcs = (encounter: string, asNpc: Lineup['asNpc'], mark: () => string): { drop: string[]; figures: Figure[] } => ({
  drop: asNpc.map(({ figure }) => figure.id),
  figures: asNpc.map(({ who, figure }) => {
    const { x, y, size, kept } = figure;
    const npc = npcOf(figure);
    const { of, hidden } = standingOf(encounter, who, size, kept === true);
    return { id: mark(), of, size, spot: mark(), x, y, ...(hidden ? { kept: true as const } : {}), ...(npc && of.kind === 'fighter' ? { npc } : {}) };
  }),
});

/** NPCs on the map nobody asked about yet. `linked`: pids of those that were joined once; whoever took that back wants the NPC to stay one. */
export const toLink = ({ asNpc }: Lineup, linked: ReadonlySet<string>): Lineup['asNpc'] => asNpc.filter(({ who }) => !linked.has(who.pid));

/** Nobody is missing any more */
export const isPlaced = (lineup: Lineup, linked: ReadonlySet<string>): boolean => lineup.foes.length + lineup.party.length + toLink(lineup, linked).length === 0;

/** What clearing a map after a fight does to its figures, and what it takes to undo that */
export interface Cleared {
  /** Opponents put there for the fight, as they stood */
  off: readonly Figure[];
  /** Fighters whose NPC stood there before: as they stood, and the NPC in their place */
  back: readonly { was: Figure; npc: Figure }[];
}

/**
 * Clearing a map after a fight: opponents put there for it go, NPCs who stood
 * there before are NPCs again where they stand now, on whichever side they
 * fought. Allies, neutral ones and characters stay. An NPC players still don't
 * know is kept back, as an NPC it would show its name.
 */
export function clearing(encounter: string, { combatants }: Pick<EncounterState, 'combatants'>, figures: readonly Figure[], mark: () => string): Cleared {
  const known = new Map(combatants.map((who) => [who.pid, who]));
  const off: Figure[] = [];
  const back: Cleared['back'][number][] = [];
  for (const figure of figures) {
    const { of, npc, size, x, y, kept } = figure;
    if (of.kind !== 'fighter' || of.encounter !== encounter) continue;
    const who = known.get(of.pid);
    if (npc) back.push({ was: figure, npc: { id: mark(), of: { kind: 'npc', id: npc }, size, spot: mark(), x, y, ...(kept || !who || who.hidden ? { kept: true as const } : {}) } });
    else if (!who || who.camp === 'foe') off.push(figure);
  }
  return { off, back };
}

/** Fighters players saw until now and don't any more, since their NPC would show its name: a DM role is told */
export const nowHidden = ({ back }: Cleared): Figure[] => back.flatMap(({ was, npc }) => (npc.kept && !was.kept ? [was] : []));

const replacing = (drop: readonly string[], figures: readonly Figure[]): FigureChange[] => [...(drop.length > 0 ? [{ do: 'drop', ids: drop } as const] : []), ...(figures.length > 0 ? [{ do: 'place', figures } as const] : [])];

export const clearedBy = ({ off, back }: Cleared): FigureChange[] => replacing([...off, ...back.map(({ was }) => was)].map(({ id }) => id), back.map(({ npc }) => npc));

/** Takes it back on the figures as they are now: whom somebody else moved, hid, removed or placed since stays that way */
export function uncleared({ off, back }: Cleared, figures: readonly Figure[], mark: () => string): FigureChange[] {
  const now = new Map(figures.map((figure) => [figure.id, figure]));
  const anew = ({ of, npc }: Figure, { x, y, size }: Figure, kept: boolean): Figure => ({ id: mark(), of, size, spot: mark(), x, y, ...(kept ? { kept: true as const } : {}), ...(npc ? { npc } : {}) });
  const again = off.filter(({ of }) => !figures.some((other) => sameOne(other.of, of))).map((was) => anew(was, was, was.kept === true));
  const fighters = back.flatMap(({ was, npc }) => {
    const there = now.get(npc.id);
    // Kept back only by clearing: the fight hides the name again
    return there ? [{ drop: there.id, figure: anew(was, there, there.kept === true && !(npc.kept && !was.kept)) }] : [];
  });
  return replacing(fighters.map(({ drop }) => drop), [...again, ...fighters.map(({ figure }) => figure)]);
}
