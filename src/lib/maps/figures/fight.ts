/**
 * What a map shows of a fight (plan 20261227_plan_map_figures.md, sections 4
 * and 4.1). Figures store only which fighter they stand for; everything else
 * is read here from the state of the fight, and never more than the page of
 * the fight shows the same reader: hidden opponents go through `playerView`,
 * what only DM roles know (hit points of opponents) is left out for everybody
 * else, not merely not drawn. Pure.
 */
import { playerView } from '../../encounters/conceal';
import { trackDecided } from '../../encounters/pursuitState';
import { isDown, isUnknown, nextTurn, type Authority, type Combatant, type EncounterState } from '../../encounters/state';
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
  /** Nobody told the reader which side it is on, so `camp` is not to be named */
  sideless: boolean;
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
  /**
   * What the page of the fight heads it with: turns, a pursuit without them,
   * the closing step of a round on the track, in which nobody acts, or "in
   * progress" for whoever can't read all of it. Only the first has turns here; of a fight read in part nothing is said that may be
   * outdated.
   */
  course: 'turns' | 'pursuit' | 'closing' | 'partly';
  /** In the order of the fight, without those who got away */
  order: readonly Fighter[];
  fighters: ReadonlyMap<string, Fighter>;
  /** Whoever has the turn; null before the first one */
  current: Fighter | null;
  /** The reader may end the turn, as on the page of the fight: not once a pursuit is decided, a DM role then says who got away */
  mayEnd: boolean;
}

export interface FightReader {
  userId: string;
  authority: Authority;
  /** The reader has everything that decides about turns, hit points and conditions */
  whole: boolean;
  /** What a hidden opponent is called for players, by its kind if they know that */
  unknown: (creatureType: CreatureType | null) => string;
}

function ringOf(item: Combatant, isDm: boolean): FighterRing | null {
  if (item.kind === 'pc') return item.pc ? { hp: item.pc.hp, hpMax: item.pc.hpMax, temp: item.pc.temp } : null;
  // Revealed values are for everyone; DM roles have the ones they track
  if (!isDm && item.revealed) return { hp: item.revealed.hp, hpMax: item.revealed.hpMax, temp: 0 };
  return isDm && item.hp ? { hp: item.hp.hp, hpMax: item.hp.hpMax, temp: item.hp.temp } : { parts: PARTS[item.health] };
}

/** `state` as `stateOf` gives it; who may know what is settled here, never by the caller */
export function fightOnMap(encounter: string, state: EncounterState, { userId, authority, whole, unknown }: FightReader): FightOnMap {
  const isDm = authority.dmIds.has(userId);
  const view = isDm ? state : playerView(state, unknown);
  // Without the DM key a DM role doesn't know the hidden ones either
  const nameless = isDm && state.combatants.some(({ hidden, name }) => hidden && !name) ? new Map(playerView(state, unknown).combatants.map(({ pid, name }) => [pid, name])) : null;
  const course = !whole ? 'partly' : !view.ended && view.pursuit ? 'pursuit' : !view.ended && view.track?.closing ? 'closing' : 'turns';
  const turn = view.ended || course !== 'turns' ? null : view.turn;
  const next = turn === null ? null : (nextTurn(state)?.pid ?? null);
  const fighters = new Map<string, Fighter>();
  for (const item of view.combatants) {
    const pc = item.kind === 'pc';
    // A hidden one has only the fog picture of its kind, if anything
    const image = !isDm && item.hidden && item.image && !('art' in item.image) ? null : item.image;
    fighters.set(item.pid, {
      pid: item.pid,
      name: item.name || (nameless?.get(item.pid) ?? ''),
      kind: item.kind,
      characterId: item.characterId ?? null,
      image: pc ? null : image,
      camp: item.camp,
      sideless: isUnknown(item),
      hidden: item.hidden,
      masked: isDm && item.hidden,
      ring: whole ? ringOf(item, isDm) : null,
      health: pc || !whole ? null : item.health,
      dying: whole && item.pc?.dying === true,
      dead: whole && item.pc?.dead === true,
      down: whole && isDown(item),
      away: item.away,
      conditions: !whole ? [] : activeConditions(item.conditions, 0, pc && item.pc?.dying === true).map(({ condition }) => condition),
      concentrating: whole && item.concentrating,
      turn: turn === null ? null : item.pid === turn ? 'now' : item.pid === next ? 'next' : null,
      own: item.characterId !== undefined && authority.owners.get(item.characterId) === userId,
    });
  }
  const order = [...fighters.values()].filter(({ away }) => !away);
  const current = turn === null ? null : (fighters.get(turn) ?? null);
  return { encounter, round: course === 'turns' || course === 'closing' ? view.round : 0, running: !view.ended, course, order, fighters, current, mayEnd: current !== null && (isDm || current.own) && trackDecided(state) === null };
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
