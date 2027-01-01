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
import { loadCampaignContext } from '../../lib/characters/campaignContext';
import type { Identity } from '../../lib/crypto/identity';
import { handedOut } from '../../lib/items/bundles';
import { defaultConditionOf } from '../../lib/items/carried';
import { cardKind } from '../../lib/items/cards';
import { activeStages } from '../../lib/items/conditions';
import { loadConditionSettings } from '../../lib/items/conditionStore';
import { isConsumable } from '../../lib/play/equipment';
import { createRulesContent, type ContentSource } from '../../lib/rules/srd521/content';
import { durabilityOf } from '../../lib/rules/srd521/durability';
import { entryImage } from '../../lib/srd/entryImage';
import type { ItemRarity } from '../../lib/srd/schema';
import { createEntryNames } from '../character/entryNames';
import type { LootItemOption, LootItems } from './useLootContext';

/** What a won fight yields: comes with the items, only the end of a fight needs it */
export { handOverLoot } from './lootHandoff';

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
    // Without its answer the house rule would look switched off
    loadConditionSettings(campaignId, keys, identity).then((open) => open.settings),
  ]);
  const content = createRulesContent(
    characterContentSources(sources, campaign.library.ruleset.manifest, campaign.library.entries, campaign.revisions, { characterId: null, partyIds: [] }),
  );
  const { entry: nameOf } = createEntryNames(dictionary, lang, content);
  const items = content
    .all('item')
    .map((entry): LootItemOption => {
      const data = entry.data;
      const out = handedOut(entry);
      const rarity: ItemRarity | undefined = data.magic?.rarity;
      return {
        ref: entry.ref,
        label: nameOf('item', entry.ref),
        ...(entry.disabled ? { disabled: true } : {}),
        ...(entry.ref.startsWith('srd:item:') ? { slug: entry.ref.slice('srd:item:'.length) } : {}),
        ...(out.pieces > 1 ? { pieces: out.pieces } : {}),
        ...(out.cost ? { cost: out.cost } : {}),
        ...(rarity ? { rarity } : {}),
        consumable: isConsumable({ ref: entry.ref, data }),
        image: entryImage(entry),
        kind: cardKind(entry.ref, data),
        armor: Boolean(data.armor),
        weapon: Boolean(data.weapon),
        durability: durabilityOf(entry.ref, data),
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, lang));
  const stages = activeStages(conditions);
  return { items, stages, defaultStage: defaultConditionOf(conditions), wearAuto: stages.length > 0 && conditions.wear === 'automatic' };
}
