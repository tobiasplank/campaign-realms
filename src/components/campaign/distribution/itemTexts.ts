/**
 * Rules, names and conditions of held items for the party storage. Apart from
 * shared.tsx, because the rules texts of the character sheet come with it and
 * the page for handing out needs none of them.
 */
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import type { Locale } from '../../../i18n';
import type { Identity } from '../../../lib/crypto/identity';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import { loadCampaignContext } from '../../../lib/characters/campaignContext';
import { characterContentSources } from '../../../lib/campaignContent/characterContent';
import { createRulesContent, type ContentSource, type RulesContent } from '../../../lib/rules/srd521/content';
import { createRulesLabels, type RulesLabels } from '../../character/labels';
import type { HeldItem, ItemChange } from '../../../lib/campaign/inventory';
import { activeStages, stageName, type ConditionStage } from '../../../lib/items/conditions';
import { loadConditionSettings } from '../../../lib/items/conditionStore';
import { withConditionLabels } from './shared';

export interface ItemTexts {
  content: RulesContent;
  labels: RulesLabels;
  /** Name of a held item, with its condition in brackets */
  labelOf: (item: HeldItem | ItemChange) => string;
  /** Name of the condition of a held item; null without one */
  conditionOf: (item: HeldItem) => string | null;
}

/** Rules, names and conditions of items, for lists of held items */
export async function loadItemTexts(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  sources: ContentSource[],
  dictionary: TranslationDictionary,
  lang: Locale,
): Promise<ItemTexts> {
  const [context, conditions] = await Promise.all([
    loadCampaignContext(campaignId, keys, identity),
    loadConditionSettings(campaignId, keys, identity)
      .then((loaded) => loaded.settings)
      .catch(() => null),
  ]);
  const content = createRulesContent(
    characterContentSources(sources, context.library.ruleset.manifest, context.library.entries, context.revisions, { characterId: null, partyIds: [] }),
  );
  return itemTexts(content, createRulesLabels(dictionary, lang, content), activeStages(conditions), dictionary);
}

function itemTexts(content: RulesContent, labels: RulesLabels, stages: readonly ConditionStage[], dictionary: TranslationDictionary): ItemTexts {
  return {
    content,
    labels,
    labelOf: withConditionLabels((item) => ('ref' in item ? labels.entry('item', item.ref) : item.name), stages, dictionary),
    conditionOf: (item) => {
      const stage = 'ref' in item && item.condition ? stages.find((entry) => entry.id === item.condition) : undefined;
      return stage ? stageName(stage, dictionary.itemConditions.stages) : null;
    },
  };
}
