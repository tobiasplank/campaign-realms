/**
 * What a map shows of a fight (plan 20261227_plan_map_figures.md, sections 4
 * and 4.1). Figures store only which fighter they stand for; everything else
 * is read here from the state of the fight, and never more than the page of
 * the fight shows the same reader: hidden opponents go through `playerView`,
 * what only DM roles know (hit points of opponents) is left out for everybody
 * else, not merely not drawn. Pure.
 */
import { playerView } from '../../encounters/conceal';
import { isDown, nextTurn, type Authority, type Combatant, type EncounterState } from '../../encounters/state';
import type { CombatantImage, CombatantKind, HealthState } from '../../encounters/events';
import type { Camp } from '../../encounters/prepared';
import { activeConditions, type ActiveCondition } from '../../play/conditions';
import type { CreatureType } from '../../srd/schema';

/** How much of the ring is drawn: hit points where the reader knows them, otherwise four parts */
export type FighterRing = { hp: number; hpMax: number; temp: number } | { parts: 0 | 1 | 2 | 3 | 4 };

const PARTS: Record<HealthState, 0 | 1 | 2 | 3 | 4> = { unhurt: 4, scratched: 3, bloodied: 2, nearly: 1, defeated: 0 };

export interface Fighter {
  pid: string;
  /** As in the fight, "Unknown 2" for players while it is hidden */
  name: string;
  kind: CombatantKind;
  /** Player characters: their picture comes from their card */
  characterId: string | null;
  image: CombatantImage | null;
  camp: Camp;
  /** Players don't know who it is */
  hidden: boolean;
  /** The reader does, and is told that players don't */
  masked: boolean;
  /** Null while the owner of a character hasn't reported its hit points yet */
  ring: FighterRing | null;
  /** The word for opponents; null for player characters, who have hit points */
  health: HealthState | null;
  dying: boolean;
  dead: boolean;
  /** Defeated, dead or dying: grey */
  down: boolean;
  /** Got away, no longer in the fight */
  away: boolean;
  conditions: readonly ActiveCondition['condition'][];
  concentrating: boolean;
  /** Has the turn, or comes next */
  turn: 'now' | 'next' | null;
  /** The reader's own character */
  own: boolean;
}

export interface FightOnMap {
  encounter: string;
  round: number;
  /** Still running, so that turns and buttons mean something */
  running: boolean;
  /** In the order of the fight, without those who got away */
  order: readonly Fighter[];
  fighters: ReadonlyMap<string, Fighter>;
  /** Whoever has the turn; null before the first one */
  current: Fighter | null;
  /** The reader may end the turn, as on the page of the fight */
  mayEnd: boolean;
}

export interface FightReader {
  userId: string;
  authority: Authority;
  /** What a hidden opponent is called for players, by its kind if they know that */
  unknown: (creatureType: CreatureType | null) => string;
}

function ringOf(item: Combatant, isDm: boolean): FighterRing | null {
  if (item.kind === 'pc') return item.pc ? { hp: item.pc.hp, hpMax: item.pc.hpMax, temp: item.pc.temp } : null;
  return isDm && item.hp ? { hp: item.hp.hp, hpMax: item.hp.hpMax, temp: item.hp.temp } : { parts: PARTS[item.health] };
}

/** `state` as `stateOf` gives it; who may know what is settled here, never by the caller */
export function fightOnMap(encounter: string, state: EncounterState, { userId, authority, unknown }: FightReader): FightOnMap {
  const isDm = authority.dmIds.has(userId);
  const view = isDm ? state : playerView(state, unknown);
  const next = view.ended || view.turn === null ? null : (nextTurn(state)?.pid ?? null);
  const fighters = new Map<string, Fighter>();
  for (const item of view.combatants) {
    const pc = item.kind === 'pc';
    // A hidden one has only the fog picture of its kind, if anything
    const image = !isDm && item.hidden && item.image && !('art' in item.image) ? null : item.image;
    fighters.set(item.pid, {
      pid: item.pid,
      name: item.name,
      kind: item.kind,
      characterId: item.characterId ?? null,
      image: pc ? null : image,
      camp: item.camp,
      hidden: item.hidden,
      masked: isDm && item.hidden,
      ring: ringOf(item, isDm),
      health: pc ? null : item.health,
      dying: item.pc?.dying === true,
      dead: item.pc?.dead === true,
      down: isDown(item),
      away: item.away,
      conditions: activeConditions(item.conditions, 0, pc && item.pc?.dying === true).map(({ condition }) => condition),
      concentrating: item.concentrating,
      turn: view.ended ? null : item.pid === view.turn ? 'now' : item.pid === next ? 'next' : null,
      own: item.characterId !== undefined && authority.owners.get(item.characterId) === userId,
    });
  }
  const order = [...fighters.values()].filter(({ away }) => !away);
  const current = view.ended || view.turn === null ? null : (fighters.get(view.turn) ?? null);
  return { encounter, round: view.round, running: !view.ended, order, fighters, current, mayEnd: current !== null && (isDm || current.own) };
}

/** The fights the figures of a map belong to */
export interface FightsOnMap {
  /** The one that runs now, when somebody on this map takes part in it */
  running: FightOnMap | null;
  /** By encounter, also those that have ended or are paused */
  known: ReadonlyMap<string, FightOnMap>;
}
export const NO_FIGHTS: FightsOnMap = { running: null, known: new Map() };

/** The fighter a character's figure stands for, while a fight runs with it */
export const fighterOf = ({ running, fighters }: FightOnMap, characterId: string): Fighter | null => (running ? [...fighters.values()].find((fighter) => fighter.characterId === characterId) : undefined) ?? null;
