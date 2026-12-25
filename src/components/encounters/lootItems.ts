/**
 * Every item of the campaign for the loot of an encounter, named in the
 * member's language, with the item condition house rule. Loaded apart from
 * the encounter pages (`useLootContext.ts`): naming entries brings the texts
 * of the character wizard and the checks of characters.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characterWizard';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { characterContentSources } from '../../lib/campaignContent/characterContent';
import { loadCampaignContext } from '../../lib/characters/campaignCheck';
import type { Identity } from '../../lib/crypto/identity';
import { defaultConditionOf } from '../../lib/items/carried';
import { activeStages } from '../../lib/items/conditions';
import { loadConditionSettings } from '../../lib/items/conditionStore';
import { isConsumable } from '../../lib/play/equipment';
import { createRulesContent, type ContentSource } from '../../lib/rules/srd521/content';
import { durabilityOf } from '../../lib/rules/srd521/durability';
import { localize } from '../../lib/srd/content';
import type { ItemRarity } from '../../lib/srd/schema';
import { createEntryNames } from '../character/entryNames';
import type { LootItemOption, LootItems } from './useLootContext';

export async function loadLootItems(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  sources: readonly ContentSource[],
  dictionary: TranslationDictionary,
  lang: string,
): Promise<LootItems> {
  const [campaign, conditions] = await Promise.all([
    loadCampaignContext(campaignId, keys, identity),
    loadConditionSettings(campaignId, keys, identity)
      .then((open) => open.settings)
      .catch(() => null),
  ]);
  const content = createRulesContent(
    characterContentSources(sources, campaign.library.ruleset.manifest, campaign.library.entries, campaign.revisions, { characterId: null, partyIds: [] }),
  );
  const { entry: nameOf } = createEntryNames(dictionary, lang, content);
  const items = content
    .list('item')
    .map((entry): LootItemOption => {
      const data = entry.data;
      const rarity: ItemRarity | undefined = data.magic?.rarity;
      return {
        ref: entry.ref,
        label: nameOf('item', entry.ref),
        englishName: localize(entry.name, 'en'),
        ...(entry.ref.startsWith('srd:item:') ? { slug: entry.ref.slice('srd:item:'.length) } : {}),
        ...(data.cost ? { cost: data.cost } : {}),
        ...(rarity ? { rarity } : {}),
        consumable: isConsumable({ ref: entry.ref, data }),
        armor: Boolean(data.armor),
        weapon: Boolean(data.weapon),
        durability: durabilityOf(entry.ref, data),
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, lang));
  const stages = activeStages(conditions);
  return { items, stages, defaultStage: defaultConditionOf(conditions), wearAuto: stages.length > 0 && conditions?.wear === 'automatic' };
}
