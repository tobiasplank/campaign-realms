/**
 * What a fight's card shows (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): the picture of
 * the strongest opponent, the party and how many stand against it. Pure;
 * players pass the state through `playerView` first, so opponents still
 * hidden stay unknown.
 */
import type { CombatantImage, EncounterResult } from './events';
import type { PreparedParticipant } from './prepared';
import type { EncounterReport } from './report';
import type { Combatant } from './state';

type Fighter = Pick<Combatant, 'pid' | 'name' | 'side' | 'kind' | 'characterId' | 'health'> & {
  image: CombatantImage | null;
  hidden?: boolean;
  stats?: { hpMax: number | null } | null;
};

export interface CardSides {
  /** The player characters */
  party: Fighter[];
  /** The opponent on the picture, one with a picture first; null without opponents or while every one is unknown */
  lead: Fighter | null;
  opponents: number;
  /** Nobody knows any opponent yet */
  unknown: boolean;
}

/** "Wolf 2" is one of several wolves */
const kindOf = (name: string): string => name.replace(/ \d+$/, '');

/**
 * The strongest opponent among those with a picture, else among all: by hit
 * points where the reader knows them (DM roles), otherwise the one of the
 * rarest kind, which is the leader in most fights; at a tie the first
 */
function strongest(opponents: readonly Fighter[]): Fighter | null {
  const count = new Map<string, number>();
  for (const item of opponents) count.set(kindOf(item.name), (count.get(kindOf(item.name)) ?? 0) + 1);
  const rank = (item: Fighter): number[] => [item.image ? 0 : 1, -(item.stats?.hpMax ?? 0), count.get(kindOf(item.name)) ?? 0];
  let best: Fighter | null = null;
  for (const item of opponents) {
    if (!best) {
      best = item;
      continue;
    }
    const [a, b] = [rank(item), rank(best)];
    const first = a.findIndex((value, index) => value !== b[index]);
    if (first >= 0 && a[first] < b[first]) best = item;
  }
  return best;
}

export function cardSides(fighters: readonly Fighter[]): CardSides {
  const opponents = fighters.filter((item) => item.side === 'enemies' && item.kind !== 'pc');
  const known = opponents.filter((item) => !item.hidden);
  return { party: fighters.filter((item) => item.kind === 'pc'), lead: strongest(known), opponents: opponents.length, unknown: opponents.length > 0 && known.length === 0 };
}

/** Opponents that stayed hidden to the end aren't in the report, so one without any was fought against the unknown */
export function reportSides(report: EncounterReport): CardSides {
  const sides = cardSides(report.fighters.map((item) => ({ ...item, image: item.image ?? null })));
  return { ...sides, unknown: sides.opponents === 0 };
}

/** The strongest opponent of a prepared fight by its XP among those with a picture, else among all; without any XP (NPCs) the first */
export function strongestParticipant(participants: readonly PreparedParticipant[], xpOf: (participant: PreparedParticipant) => number, pictured: (participant: PreparedParticipant) => boolean): PreparedParticipant | null {
  const rank = (item: PreparedParticipant) => (pictured(item) ? 1_000_000_000 : 0) + xpOf(item);
  let best: PreparedParticipant | null = null;
  for (const item of participants) {
    if (item.side !== 'enemies' || item.source === 'pc' || item.source === 'party') continue;
    if (!best || rank(item) > rank(best)) best = item;
  }
  return best;
}

/** How a fight's result is called; one without a stored result is a draw, or a pursuit when it ended as one */
export type FightOutcome = EncounterResult | 'draw' | 'pursuit';
export const outcomeOf = (result: EncounterResult | null): FightOutcome => result ?? 'draw';
export const reportOutcome = (report: Pick<EncounterReport, 'result' | 'chase'>): FightOutcome => report.result ?? (report.chase ? 'pursuit' : 'draw');
