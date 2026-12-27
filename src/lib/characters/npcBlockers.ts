/**
 * What keeps a DM role's own character from becoming an NPC (plan
 * 20261221_plan_next_stage/04, FB-18). The database names the reasons with
 * ids only (`npc_conversion_blockers`); the browser knows the titles of the
 * fights and the names of the characters.
 */
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../ui/format';

export const NPC_BLOCK_REASONS = ['fight_running', 'fight_paused', 'fight_result', 'trade', 'transfer', 'request'] as const;
export type NpcBlockReason = (typeof NPC_BLOCK_REASONS)[number];

export interface NpcBlocker {
  /** `fight_unsure`: only the browser says so, about a fight it can't read as a whole (`npcFights.ts`) */
  reason: NpcBlockReason | 'fight_unsure';
  /** The encounter, or the other character of a trade */
  refId: string | null;
}

export const toNpcBlockReason = (value: unknown): NpcBlockReason | null => NPC_BLOCK_REASONS.find((reason) => reason === value) ?? null;

export const isFightBlocker = (blocker: NpcBlocker): boolean => blocker.reason.startsWith('fight_');

/** An open fight the character takes no part in, read up to event `seq` */
export interface AbsentFight {
  id: string;
  seq: number;
}

interface Names {
  character: string;
  /** Title of an encounter, null when it can't be read */
  fight: (id: string) => string | null;
  /** Name of another character, null when it can't be read */
  other: (id: string) => string | null;
}

/** One sentence per blocker, fights first as the database lists them */
export function npcBlockerTexts(blockers: readonly NpcBlocker[], names: Names, t: TranslationDictionary['characters']['toNpc']['blockers']): string[] {
  return blockers.map(({ reason, refId }) => {
    const { character } = names;
    if (reason === 'transfer' || reason === 'request') return formatMessage(t[reason], { character });
    if (reason === 'trade') {
      const other = refId ? names.other(refId) : null;
      return other ? formatMessage(t.trade, { other }) : t.tradeUnknown;
    }
    const fight = refId ? names.fight(refId) : null;
    return fight ? formatMessage(t[reason], { character, fight }) : formatMessage(t[`${reason}_unknown`], { character });
  });
}

/** Something the DM ends themselves; the others name their own next step */
const ENDS_BY_HAND: readonly NpcBlocker['reason'][] = ['fight_running', 'fight_paused', 'fight_unsure', 'trade'];

/** Something the own sheet books once it is open; the campaign's view of the character never does */
export const needsSheet = (blockers: readonly NpcBlocker[]): boolean => blockers.some(({ reason }) => reason === 'fight_result' || reason === 'request');

/** The closing sentence: what to do before the character can become an NPC */
export function resolveText(blockers: readonly NpcBlocker[], t: Pick<TranslationDictionary['characters']['toNpc'], 'finish' | 'settle'>): string {
  if (!blockers.every(({ reason }) => ENDS_BY_HAND.includes(reason))) return t.settle;
  if (blockers.length === 1) return t.finish.one;
  return blockers.length === 2 ? t.finish.two : t.finish.other;
}
