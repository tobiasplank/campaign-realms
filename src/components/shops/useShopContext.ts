/** Names, items, stages and coins the shops show: loaded once, and again with new keys (phase H; redesign) */
import { useEffect, useState } from 'react';
import { createEntryNames } from '../character/entryNames';
import { KIND_ICONS } from '../character/sheet/itemIcons';
import { wearersLine } from '../character/wearer';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { characterNames } from '../../lib/campaign/characterCards';
import { defaultCurrencyBook } from '../../lib/campaign/currency';
import { loadCurrencyBook } from '../../lib/campaign/currencyStore';
import { fetchMemberships, loadParties, type PartyMembership } from '../../lib/campaign/parties';
import { characterContentSources } from '../../lib/campaignContent/characterContent';
import { loadCampaignContext } from '../../lib/characters/campaignContext';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { defaultConditionOf } from '../../lib/items/carried';
import { cardKind } from '../../lib/items/cards';
import { loadConditionSettings } from '../../lib/items/conditionStore';
import { activeStages } from '../../lib/items/conditions';
import { createRulesContent, type ContentSource } from '../../lib/rules/srd521/content';
import { itemInfoOf, type ItemInfo } from '../../lib/shops/order';
import type { ShopCategory } from '../../lib/shops/shop';
import { campaignRef, contentKey, localize, parseContentRef } from '../../lib/srd/content';
import { entryImage } from '../../lib/srd/entryImage';
import type { ItemLook, NamedOption, ShopContext } from './context';

interface ShopContextInput {
  campaignId: string;
  keys: CampaignKeys | null;
  identity: Identity;
  records: CampaignCharacterRecord[];
  sources: ContentSource[];
  lang: Locale;
  dictionary: TranslationDictionary;
}

/** An item the reader can't open shows the sign of its kind */
const CATEGORY_ICONS: Record<ShopCategory, ItemLook['icon']> = { weapon: KIND_ICONS.weapon, armor: KIND_ICONS.armor, tool: KIND_ICONS.tool, magic: KIND_ICONS.focus, gear: KIND_ICONS.gear };

/** Only for `useShopContext` and its tests */
export async function openContext({ campaignId, identity, records, sources, lang, dictionary }: ShopContextInput, keys: CampaignKeys): Promise<ShopContext> {
  const byName = (a: NamedOption, b: NamedOption) => a.name.localeCompare(b.name, lang);
  const [parties, names, campaign, conditions, currencies, memberships] = await Promise.all([
    loadParties(campaignId, keys, identity, (text) => localize(text, lang, ['en'])).catch(() => []),
    characterNames(campaignId, records, identity).catch(() => null),
    loadCampaignContext(campaignId, keys, identity).catch(() => null),
    loadConditionSettings(campaignId, keys, identity)
      .then((loaded) => loaded.settings)
      .catch(() => null),
    loadCurrencyBook(campaignId, keys, identity).catch(() => null),
    fetchMemberships(campaignId).catch(() => [] as PartyMembership[]),
  ]);
  const content = createRulesContent(campaign ? characterContentSources(sources, campaign.library.ruleset.manifest, campaign.library.entries, campaign.revisions, { characterId: null, partyIds: [] }) : sources);
  const { entry: nameOf } = createEntryNames(dictionary, lang, content);
  // Campaign items by id, so a newer revision still prices the same line
  const campaignInfo = new Map<string, ItemInfo>();
  // Goods may be items only DM roles read or unlocked for some: who can open them reads their name
  const campaignNames = new Map<string, string>();
  for (const entry of campaign?.library.entries ?? []) {
    if (entry.kind !== 'item') continue;
    campaignInfo.set(`campaign:${entry.id}`, itemInfoOf(entry.payload.data, `campaign:${entry.id}`));
    campaignNames.set(`campaign:${entry.id}`, localize(entry.payload.name, lang, ['en']));
  }
  const infoOf = (ref: string): ItemInfo | null => {
    if (ref.startsWith('campaign:')) return campaignInfo.get(contentKey(ref)) ?? null;
    // A variant of the campaign counts with its own price, as on the sheet and when the order is booked
    const item = content.get('item', ref);
    return item ? itemInfoOf(item.data, ref) : null;
  };
  return {
    keys,
    parties: parties.map((party) => ({ id: party.id, name: localize(party.name, lang, ['en']) })).sort(byName),
    characters: [...(names ?? [])].map(([id, name]) => ({ id, name })).sort(byName),
    namesUnread: names === null,
    memberships,
    items: content
      .list('item')
      .map((entry) => ({ ref: entry.ref, label: nameOf('item', entry.ref), info: infoOf(entry.ref) ?? itemInfoOf(entry.data, entry.ref) }))
      .sort((a, b) => a.label.localeCompare(b.label, lang)),
    itemLabel: (ref) => (content.get('item', ref) ? '' : campaignNames.get(contentKey(ref))) || nameOf('item', ref),
    lookOf: (ref, category) => {
      const entry = content.get('item', ref);
      return { image: entryImage(entry), icon: entry || !category ? KIND_ICONS[cardKind(ref, entry?.data)] : CATEGORY_ICONS[category] };
    },
    campaignName: (ref) => campaignNames.get(contentKey(ref)) || null,
    currentRef: (ref) => {
      const parsed = parseContentRef(ref);
      const revision = parsed?.source === 'campaign' ? campaign?.revisions.get(parsed.contentId) : undefined;
      return parsed?.source === 'campaign' && revision ? campaignRef(parsed.contentId, revision) : ref;
    },
    infoOf,
    wearersOf: (ref) => {
      const wearers = content.get('item', ref)?.data.wearers;
      return wearers ? wearersLine(wearers, dictionary, lang) : null;
    },
    stages: activeStages(conditions),
    conditions,
    defaultCondition: defaultConditionOf(conditions),
    book: currencies?.book ?? defaultCurrencyBook(),
  };
}

export function useShopContext(input: ShopContextInput): { context: ShopContext | null; failed: boolean } {
  const { campaignId, keys, identity, records, sources, lang, dictionary } = input;
  const [context, setContext] = useState<ShopContext | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!keys) return;
    let active = true;
    openContext({ campaignId, keys, identity, records, sources, lang, dictionary }, keys).then(
      (opened) => active && setContext(opened),
      (err: unknown) => {
        console.error('[shops] Opening the shops failed:', err instanceof Error ? err.name : 'unknown');
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, records, sources, lang, dictionary]);
  return { context, failed };
}
