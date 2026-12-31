/**
 * Which items belong to a quest, for views that sell them or throw them away (plan
 * 20261221_plan_next_stage/07, phase 3b): the shop and the inventory show the
 * quest and ask once with `warningOf`. Only what the reader's own quests name
 * counts. Load it with `import()`, and only while the quests module is on: it
 * brings everything about reading quests along.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { loadQuestBook } from '.';
import { questMarks, type QuestMark } from './questItems';

export { marksOf, warningOf } from './questItems';

export async function loadQuestMarks(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, QuestMark[]>> {
  return questMarks((await loadQuestBook(campaignId, keys, identity)).quests);
}
