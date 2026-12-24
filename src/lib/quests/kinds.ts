/**
 * Kinds of campaign content quests enters (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseQuestBoard } from './board';
import { parseQuest, parseQuestSecret, parseQuestSettings, parseQuestVeil } from './quest';

export const QUEST_CONTENT = {
  quest: strict(parseQuest),
  quest_secret: strict(parseQuestSecret),
  quest_veil: strict(parseQuestVeil),
  quest_settings: strict(parseQuestSettings),
  quest_board: strict(parseQuestBoard),
} as const satisfies ContentKinds;
