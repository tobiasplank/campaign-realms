/**
 * Kinds of campaign content quests enters (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseQuestBoard } from './board';
import { parseQuestSecretRow } from './boardPlace';
import { parseQuest, parseQuestSettings, parseQuestVeil } from './quest';

export const QUEST_CONTENT = {
  quest: strict(parseQuest),
  quest_secret: strict(parseQuestSecretRow),
  quest_veil: strict(parseQuestVeil),
  quest_settings: strict(parseQuestSettings),
  quest_board: strict(parseQuestBoard),
} as const satisfies ContentKinds;
