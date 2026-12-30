/**
 * What a fight needs of its NPCs: their combat values, and the gear of their
 * stat block, which they get when it begins, and again before their loot is
 * worked out (plan 20261229_plan_npc_like_characters.md, phase 5). Loaded
 * late: the encounter pages have no room for it.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/npcPage';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { npcRulesContent } from '../../lib/encounters/npcCombat';
import { fillGear } from '../../lib/npcs/carry';
import type { ContentSource } from '../../lib/rules/srd521/content';

export { loadNpcCombatStats } from '../../lib/encounters/npcCombatStats';

export const fillFightGear = (campaignId: string, keys: CampaignKeys, identity: Identity, sources: readonly ContentSource[], dictionary: TranslationDictionary, npcIds: readonly string[]): Promise<void> =>
  fillGear(campaignId, keys, identity, npcIds, () => npcRulesContent(campaignId, keys, identity, sources), dictionary.npcPage.gearReason);
