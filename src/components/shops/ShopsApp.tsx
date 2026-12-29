/**
 * Shops (phase H, plan 20261212_plan_alpha_launch section 15): the shops of a
 * campaign with merchant, location, stock and prices. Players pick one of
 * their characters, fill a cart (buy, sell, haggle) and send it as a
 * request; an open DM browser books it (ShopAutomat). DM roles write shops,
 * see cash and the trade journal and undo trades.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { withRules } from '../base/withRules';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import SearchField from '../base/SearchField';
import Tag from '../base/Tag';
import IdentityGate from '../identity/IdentityGate';
import { WorldLink } from '../world/WorldPicker';
import { fightHref, rememberFightLabel } from '../world/fightLinks';
import { loadWhereabouts, loadWorldSecrets, type OpenWorldSecret } from '../../lib/world';
import { keptPlaceKey } from '../../lib/quests/board';
import { placeKeys } from '../../lib/quests/placeKeys';
import { storeLootPrefill } from '../../lib/items/lootPrefill';
import { useWorldGraph } from '../world/useWorldGraph';
import { createEntryNames } from '../character/entryNames';
import { wearersLine } from '../character/wearer';
import { formatPurse } from '../campaign/currency/labels';
import type { ShopDraft } from './ShopEditor';
import AiTag from '../campaign/assistant/AiTag';
import { keepAiMark } from '../../lib/campaignContent/aiMark';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/codex';
import '../../i18n/parts/identity';
import '../../i18n/parts/items';
import '../../i18n/parts/shops';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';
import { characterNames } from '../../lib/campaign/characterCards';
import { nameStateOf } from '../../lib/campaign/nameState';
import { playersUnread } from '../../lib/campaign/playersUnread';
import { fetchMemberships, loadParties, type PartyMembership } from '../../lib/campaign/parties';
import { loadCurrencyBook } from '../../lib/campaign/currencyStore';
import { copperToCoins } from '../../lib/campaign/inventory';
import { defaultCurrencyBook, type CurrencyBook } from '../../lib/campaign/currency';
import { loadCampaignContext } from '../../lib/characters/campaignContext';
import { characterContentSources } from '../../lib/campaignContent/characterContent';
import { ContentRequestError } from '../../lib/campaignContent/client';
import type { CampaignCharacterRecord, CharacterRecord } from '../../lib/characters/wire';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { activeStages, defaultStage, stageName, type ConditionSettings, type ConditionStage } from '../../lib/items/conditions';
import { defaultConditionOf } from '../../lib/items/carried';
import { loadConditionSettings } from '../../lib/items/conditionStore';
import { createRulesContent, type ContentSource, type RulesContent } from '../../lib/rules/srd521/content';
import { campaignRef, contentKey, localize, parseContentRef } from '../../lib/srd/content';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showFailure, showToast } from '../../lib/ui/toast';
import { describedStock } from '../../lib/shops/describedStock';
import { itemInfoOf, plunderShop, recordedStages, type ItemInfo } from '../../lib/shops/order';
import type { ShelfReading } from '../../lib/shops/shelfCopies';
import { hasShelfRoom, shelfPapers, type PlunderRecord, type RepairRecord, type ShopCategory, type BaseStockLine, type ShopEvent, type StockLine } from '../../lib/shops/shop';
import { PaperMovedError, deleteShop, fetchShopRecipients, loadShops, previewUndo, restockFromBase, saveShop, undoShopTrade, updateShop, type OpenShop, type ShopRecipients, type UndoPreview } from '../../lib/shops';
import KeyEmpty from '../campaign/workspace/KeyEmpty';

// Loaded when they are shown (fix plan S8)
const ShopEditor = later(() => import('./ShopEditor'), { spinner: true });
// A shop is open as soon as the shops are loaded; the files come while they load
const ShopCart = later(() => import('./ShopCart'), { spinner: true });
const ShopDecisions = later(() => import('./ShopDecisions'));
const ShopPaperReader = later(() => import('./ShopPaperReader'));

interface ShopsAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  /** Characters of the campaign (names) */
  records: CampaignCharacterRecord[];
  /** The reader's own complete characters in this campaign, with their sheets */
  ownRecords: CharacterRecord[];
  /** SRD content: item prices, labels and the sheets of own characters */
  sources: ContentSource[];
  codexHref: string | null;
  /** DM roles with the encounters module: linked merchants join fights */
  encountersHref?: string | null;
  /** DM roles: the distribution wizard, where a plundered shop's goods go */
  distributeHref?: string | null;
  /** Null without the documents module: papers in shops wait until it is on again */
  documentsHref: string | null;
  /** Quests a paper names */
  questsHref: string | null;
  campaignPublicId: string;
}

type Dictionary = TranslationDictionary;
export type ShopLabels = Dictionary['shops'];

export interface NamedOption {
  id: string;
  name: string;
}

/** Everything list, details, cart and editor need besides the shops */
export interface ShopContext {
  keys: CampaignKeys;
  parties: NamedOption[];
  characters: NamedOption[];
  /** None of their names could be loaded */
  namesUnread: boolean;
  memberships: PartyMembership[];
  /** Items the DM may stock: reference, label, price info */
  items: { ref: string; label: string; info: ItemInfo }[];
  itemLabel: (ref: string) => string;
  /** The name of a campaign item the reader can open; null for others */
  campaignName: (ref: string) => string | null;
  /** The reference with today's revision, as the items to pick have it */
  currentRef: (ref: string) => string;
  /** Prices as both sides compute them: SRD as seeded, campaign items by id */
  infoOf: (ref: string) => ItemInfo | null;
  /** Whom a campaign item fits (house rule "Only for"); null when everyone can equip it */
  wearersOf: (ref: string) => string | null;
  stages: readonly ConditionStage[];
  conditions: ConditionSettings | null;
  defaultCondition: string | null;
  book: CurrencyBook;
  /** SRD content for deriving own sheets */
  srd: RulesContent;
}

const LIVE_TABLES = ['campaign_content', 'campaign_party_members'] as const;

function ShopsApp(props: ShopsAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Shops {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

function Shops(props: ShopsAppProps & { identity: Identity; dictionary: Dictionary }) {
  const { dictionary, identity, isDm } = props;
  const t = dictionary.shops;
  const [context, setContext] = useState<ShopContext | null>(null);
  const [shops, setShops] = useState<OpenShop[] | null>(null);
  const [recipients, setRecipients] = useState<ShopRecipients | null>(null);
  const { keys: campaignKeys, failed: keysFailed } = useCampaignKeys(props.campaignId, identity);
  const [loadFailed, setFailed] = useState(false);
  const failed = loadFailed || keysFailed;
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('shop')));
  const [editing, setEditing] = useState<{ shop: OpenShop | null } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Those the names were opened with, so names and rows change together */
  const keys = context?.keys ?? null;
  const { graph, reload: reloadGraph } = useWorldGraph(props.campaignId, keys, identity, props.lang);
  // DM roles: which merchants can fight (links of their world person)
  const [personLinks, setPersonLinks] = useState<Map<string, OpenWorldSecret>>(new Map());
  useEffect(() => {
    if (!isDm || !keys || !props.encountersHref) return;
    let active = true;
    loadWorldSecrets(props.campaignId, keys, identity)
      .then((loaded) => active && setPersonLinks(loaded))
      .catch((err) => console.error('[shops] Loading person links failed:', err));
    return () => {
      active = false;
    };
  }, [isDm, keys, identity, props.campaignId, props.encountersHref]);

  useEffect(() => {
    ShopCart.preload();
    if (isDm) ShopDecisions.preload();
  }, [isDm]);

  // Names, items, stages and coins: loaded once, and again with new keys
  useEffect(() => {
    if (!campaignKeys) return;
    let active = true;
    (async () => {
      const byName = (a: NamedOption, b: NamedOption) => a.name.localeCompare(b.name, props.lang);
      const [parties, names, campaign, conditions, currencies, memberships] = await Promise.all([
        loadParties(props.campaignId, campaignKeys, identity, (text) => localize(text, props.lang, ['en'])).catch(() => []),
        characterNames(props.campaignId, props.records, identity).catch(() => null),
        loadCampaignContext(props.campaignId, campaignKeys, identity).catch(() => null),
        loadConditionSettings(props.campaignId, campaignKeys, identity)
          .then((loaded) => loaded.settings)
          .catch(() => null),
        loadCurrencyBook(props.campaignId, campaignKeys, identity).catch(() => null),
        fetchMemberships(props.campaignId).catch(() => [] as PartyMembership[]),
      ]);
      const srd = createRulesContent(props.sources);
      const content = createRulesContent(
        campaign ? characterContentSources(props.sources, campaign.library.ruleset.manifest, campaign.library.entries, campaign.revisions, { characterId: null, partyIds: [] }) : props.sources,
      );
      const { entry: nameOf } = createEntryNames(dictionary, props.lang, content);
      // Campaign items by id, so a newer revision still prices the same line
      const campaignInfo = new Map<string, ItemInfo>();
      for (const entry of campaign?.library.entries ?? []) if (entry.kind === 'item') campaignInfo.set(`campaign:${entry.id}`, itemInfoOf(entry.payload.data, `campaign:${entry.id}`));
      const wearersOf = (ref: string): string | null => {
        const wearers = content.get('item', ref)?.data.wearers;
        return wearers ? wearersLine(wearers, dictionary, props.lang) : null;
      };
      const infoOf = (ref: string): ItemInfo | null => {
        if (ref.startsWith('campaign:')) return campaignInfo.get(contentKey(ref)) ?? null;
        const item = srd.get('item', ref);
        return item ? itemInfoOf(item.data, ref) : null;
      };
      // Goods may be items only DM roles read or unlocked for some: who can open them reads their name
      const campaignNames = new Map<string, string>((campaign?.library.entries ?? []).flatMap((entry) => (entry.kind === 'item' ? [[`campaign:${entry.id}`, localize(entry.payload.name, props.lang, ['en'])] as const] : [])));
      const itemLabel = (ref: string) => (content.get('item', ref) ? '' : campaignNames.get(contentKey(ref))) || nameOf('item', ref);
      const currentRef = (ref: string) => {
        const parsed = parseContentRef(ref);
        const revision = parsed?.source === 'campaign' ? campaign?.revisions.get(parsed.contentId) : undefined;
        return parsed?.source === 'campaign' && revision ? campaignRef(parsed.contentId, revision) : ref;
      };
      const items = content
        .list('item')
        .map((entry) => ({ ref: entry.ref, label: nameOf('item', entry.ref), info: infoOf(entry.ref) ?? itemInfoOf(entry.data, entry.ref) }))
        .sort((a, b) => a.label.localeCompare(b.label, props.lang));
      if (!active) return;
      setContext({
        keys: campaignKeys,
        parties: parties.map((party) => ({ id: party.id, name: localize(party.name, props.lang, ['en']) })).sort(byName),
        characters: [...(names ?? [])].map(([id, name]) => ({ id, name })).sort(byName),
        namesUnread: names === null,
        memberships,
        items,
        itemLabel,
        campaignName: (ref) => campaignNames.get(contentKey(ref)) || null,
        currentRef,
        infoOf,
        wearersOf,
        stages: activeStages(conditions),
        conditions,
        defaultCondition: defaultConditionOf(conditions),
        book: currencies?.book ?? defaultCurrencyBook(),
        srd,
      });
    })().catch((err) => {
      console.error('[shops] Opening the shops failed:', err);
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [props.campaignId, props.records, props.sources, props.lang, campaignKeys, identity, dictionary]);

  const reload = useCallback(async () => {
    if (!keys) return;
    try {
      const [loaded, people] = await Promise.all([loadShops(props.campaignId, keys, identity), isDm ? fetchShopRecipients(props.campaignId, identity).catch(() => null) : Promise.resolve(null)]);
      setShops(loaded);
      if (people) setRecipients(people);
      setFailed(false);
    } catch (err) {
      console.error('[shops] Loading the shops failed:', err);
      setFailed(true);
    }
  }, [keys, props.campaignId, identity, isDm]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useRealtime(props.campaignId, LIVE_TABLES, () => void reload(), { enabled: keys !== null, throttleMs: 1000 });

  // Goods that lost their name get it back; customers who can't open the item read it there
  const described = useRef(new Set<string>());
  useEffect(() => {
    if (!isDm || !context) return;
    const describe = <T extends StockLine | BaseStockLine>(lines: readonly T[]) => describedStock(lines, context.campaignName, context.infoOf);
    for (const { id, payload } of shops ?? []) {
      if (described.current.has(id) || describe(payload.stock) === payload.stock) continue;
      described.current.add(id);
      updateShop(
        props.campaignId,
        id,
        (shop, secret) => ({ shop: { ...shop, stock: [...describe(shop.stock)] }, secret: secret.baseStock ? { ...secret, baseStock: [...describe(secret.baseStock)] } : secret }),
        context.keys,
        identity,
      ).catch((err: unknown) => console.error('[shops] Naming the goods of a shop failed:', err instanceof Error ? err.name : 'unknown'));
    }
  }, [isDm, context, shops, props.campaignId, identity]);

  // DM roles read the titles of the papers that lie here or went over the counter
  const [titles, setTitles] = useState<ReadonlyMap<string, string>>(new Map());
  const hasDocuments = props.documentsHref !== null;
  useEffect(() => {
    if (!isDm || !hasDocuments || !keys || !shops?.some(({ secret }) => secret && (secret.payload.papers || secret.payload.plundered || secret.payload.journal.some((event) => event.papers)))) return;
    let active = true;
    import('../../lib/documents/shopPapers')
      .then((papers) => papers.loadPaperTitles(props.campaignId, keys, identity))
      .then((loaded) => active && setTitles(loaded))
      .catch((err: unknown) => console.error('[shops] Loading the titles of papers failed:', err instanceof Error ? err.name : 'unknown'));
    return () => {
      active = false;
    };
  }, [isDm, hasDocuments, keys, identity, props.campaignId, shops]);
  const titleOf = useCallback((shop: OpenShop, paperId: string) => titles.get(shop.secret?.payload.papers?.[paperId] ?? ''), [titles]);

  const visible = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return (shops ?? []).filter((shop) => {
      const location = shop.payload.worldId ? (graph?.byId.get(shop.payload.worldId)?.payload.title ?? '') : '';
      const text = `${shop.payload.name} ${shop.payload.merchant.name} ${location}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [shops, query, graph]);
  const current = shops?.find((shop) => shop.id === selected) ?? null;

  // Reading a paper without a seal, before anybody buys it
  const nameById = useMemo(() => new Map((context?.characters ?? []).map(({ id, name }) => [id, name])), [context]);
  const [reading, setReading] = useState<{ id: string; paper: ShelfReading | null } | null>(null);
  const read = async (shop: OpenShop, paperId: string) => {
    if (!keys) return;
    setReading({ id: paperId, paper: null });
    try {
      const copies = await import('../../lib/shops/shelfCopies');
      const own = isDm && shop.secret ? shelfPapers(shop.payload, shop.secret.payload).find((paper) => paper.id === paperId) : undefined;
      const paper = own ? await copies.readFromDocument(props.campaignId, own, keys, identity) : await copies.readShelfCopy(props.campaignId, paperId, keys, identity);
      if (!paper) showToast(t.papers.notReadable, 'warning');
      setReading((current) => (current?.id !== paperId ? current : paper ? { id: paperId, paper } : null));
    } catch (err) {
      console.error('[shops] Opening a paper failed:', err instanceof Error ? err.name : 'unknown');
      showToast(t.papers.readFailed, 'danger');
      setReading((current) => (current?.id === paperId ? null : current));
    }
  };

  const select = (id: string | null) => {
    setSelected(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('shop', id);
    else url.searchParams.delete('shop');
    window.history.replaceState(null, '', url);
  };

  const save = async (draft: ShopDraft, previous: OpenShop | null) => {
    if (!context || !recipients) return;
    setBusy(true);
    try {
      // By place: stored for the characters there now, later moves follow in `reconcilePlaces`
      const worldId = draft.payload.worldId;
      let payload = draft.payload;
      if (draft.visibility === 'place') {
        if (!graph || !worldId) throw new Error('the world is not loaded');
        const { whereabouts } = await loadWhereabouts(props.campaignId, context.keys, identity);
        payload = { ...payload, show: 'place', audience: keptPlaceKey(placeKeys(graph, whereabouts, recipients), previous?.payload)(worldId) };
      }
      if (draft.seals?.size) await (await import('../../lib/documents/shopPapers')).setSeals(props.campaignId, draft.seals, context.keys, identity);
      const id = await saveShop(
        { campaignId: props.campaignId, id: previous?.id ?? uuidV7(), payload, visibility: draft.visibility === 'place' ? 'selected' : draft.visibility, cash: draft.cash, notes: draft.notes, baseStock: draft.baseStock, ...(draft.papers ? { papers: draft.papers } : {}), previous },
        recipients,
        context.keys,
        identity,
      );
      showToast(t.saved);
      setEditing(null);
      await reload();
      select(id);
    } catch (err) {
      console.error('[shops] Saving the shop failed:', err);
      showFailure(err, t.saveFailed, err instanceof ContentRequestError);
    } finally {
      setBusy(false);
    }
  };

  // Members who may edit the shop take back the assistant's mark once they made it their own
  const removeAi = async (shop: OpenShop) => {
    if (!context) return false;
    await updateShop(props.campaignId, shop.id, (payload, secret) => ({ shop: keepAiMark({ ...payload, ai: false }, null), secret }), context.keys, identity);
    await reload();
  };

  const restock = async (shop: OpenShop) => {
    if (!context) return;
    if (!shop.secret?.payload.baseStock?.length) {
      showToast(t.restockNoBase, 'warning');
      return;
    }
    setBusy(true);
    try {
      const changed = await restockFromBase(props.campaignId, shop.id, context.keys, identity);
      showToast(changed ? t.restocked.replace('{count}', String(changed)) : t.restockNothing);
      if (changed) await reload();
    } catch (err) {
      console.error('[shops] Restocking failed:', err);
      showToast(t.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  /** Hands stock and cash to the distribution wizard; the shop is emptied when the distribution is confirmed */
  const plunder = (shop: OpenShop) => {
    if (!context || !props.distributeHref || !shop.secret) return;
    const taken = plunderShop(shop.payload, shop.secret.payload);
    const goods = taken.items.length > 0 || Object.keys(taken.coins).length > 0;
    const papers = hasDocuments ? taken.papers : [];
    if (!goods && papers.length === 0) {
      showToast(t.plunderEmpty, 'warning');
      return;
    }
    storeLootPrefill(props.campaignId, {
      v: 1,
      title: formatMessage(t.plunderTitle, { name: shop.payload.name }),
      characters: [],
      xp: 0,
      gear: [],
      items: taken.items,
      ...(Object.keys(taken.coins).length > 0 ? { coins: taken.coins } : {}),
      booking: { kind: 'shop', shopId: shop.id, ...(papers.length > 0 ? { papers } : {}), ...(goods ? {} : { papersOnly: true }) },
    });
    window.location.assign(`${props.distributeHref}?loot=1`);
  };

  const remove = async (shop: OpenShop) => {
    setBusy(true);
    try {
      await deleteShop(props.campaignId, shop);
      showToast(t.deleted);
      select(null);
      await reload();
    } catch (err) {
      console.error('[shops] Deleting the shop failed:', err);
      showToast(t.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  if (failed && !shops) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!context || !shops) return <p className="text-sm text-fg-muted">{t.loading}</p>;

  if (editing) {
    return (
      <ShopEditor
        dictionary={dictionary}
        campaignId={props.campaignId}
        identity={identity}
        context={context}
        graph={graph}
        reloadGraph={reloadGraph}
        shop={editing.shop}
        documentsHref={props.documentsHref}
        taken={new Set(shops.flatMap((shop) => (shop.id === editing.shop?.id ? [] : Object.values(shop.secret?.payload.papers ?? {}))))}
        busy={busy || !recipients}
        onCancel={() => setEditing(null)}
        onSave={(draft) => void save(draft, editing.shop)}
      />
    );
  }

  if (shops.length === 0) {
    return (
      <KeyEmpty
        rows={['shop']}
        size="stage"
        art="empty-shops"
        title={isDm ? t.emptyPage.title : t.emptyPage.playerTitle}
        action={(first) =>
          isDm && (
            <Button variant="primary" icon="plus" onClick={() => setEditing({ shop: null })}>
              {first ? t.emptyPage.action : t.create}
            </Button>
          )
        }
      >
        {isDm ? t.emptyPage.text : t.emptyPage.playerText}
      </KeyEmpty>
    );
  }

  const isNamed = (id: string) => context.characters.some((character) => character.id === id);
  const characterName = (id: string) => context.characters.find((character) => character.id === id)?.name ?? t.unknown;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <section className="space-y-3" aria-label={t.listLabel}>
        <div className="flex flex-wrap items-center gap-2">
          <SearchField value={query} onChange={setQuery} placeholder={t.search} label={t.search} clearLabel={t.clearSearch} hideLabel className="min-w-0 flex-1" />
          {isDm && (
            <Button variant="primary" icon="plus" onClick={() => setEditing({ shop: null })}>
              {t.create}
            </Button>
          )}
        </div>
        {isDm && <p className="text-2xs text-fg-muted">{t.automatHint}</p>}
        {visible.length === 0 ? (
          <p className="rounded-lg border border-line-subtle bg-surface p-4 text-sm text-fg-muted">{t.noMatches}</p>
        ) : (
          <ul className="space-y-2">
            {visible.map((shop) => {
              const location = graph && shop.payload.worldId ? (graph.byId.get(shop.payload.worldId)?.payload.title ?? dictionary.world.unknown) : null;
              return (
                <li key={shop.id}>
                  <button
                    type="button"
                    onClick={() => select(shop.id)}
                    aria-current={shop.id === selected ? 'true' : undefined}
                    className={`w-full rounded-lg border p-3 text-left transition-colors ${shop.id === selected ? 'border-line-accent bg-surface-hover' : 'border-line-subtle bg-surface hover:bg-surface-hover'}`}
                  >
                    <span className="flex items-start gap-2">
                      <Icon name="store" className="mt-0.5 text-fg-muted" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-heading">{shop.payload.name}</span>
                        {(shop.payload.merchant.name || location) && <span className="block truncate text-xs text-fg-secondary">{[shop.payload.merchant.name, location].filter(Boolean).join(' · ')}</span>}
                      </span>
                      {!shop.payload.open && <Tag variant="warning">{t.closed}</Tag>}
                      {isDm && shop.visibility === 'gm' && shop.payload.show !== 'place' && <Tag variant="neutral">{t.hidden}</Tag>}
                      <AiTag lang={props.lang} marked={shop.payload.ai} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-live="polite">
        {current ? (
          <article className="space-y-5 rounded-lg border border-line-subtle bg-surface p-5">
            <header className="space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-serif text-xl font-bold text-heading">{current.payload.name}</h2>
                  <AiTag lang={props.lang} marked={current.payload.ai} onRemove={isDm ? () => removeAi(current) : undefined} />
                </div>
                {isDm && (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" icon="pencil" onClick={() => setEditing({ shop: current })} disabled={busy}>
                      {t.edit}
                    </Button>
                    <Button variant="secondary" size="sm" icon="package" title={t.restockHint} onClick={() => void restock(current)} disabled={busy}>
                      {t.restock}
                    </Button>
                    {(() => {
                      const merchant = current.payload.merchant;
                      const secret = merchant.worldId ? personLinks.get(merchant.worldId)?.payload : undefined;
                      const href = merchant.worldId ? fightHref(props.encountersHref ?? null, secret) : null;
                      const merchantName = merchant.name || (merchant.worldId ? (graph?.byId.get(merchant.worldId)?.payload.title ?? '') : '');
                      if (href) {
                        return (
                          <a className="realm-btn realm-btn--secondary realm-btn--sm" href={href} onClick={() => rememberFightLabel(secret, merchantName)}>
                            <Icon name="swords" />
                            {t.fight}
                          </a>
                        );
                      }
                      return props.encountersHref ? (
                        <Button variant="ghost" size="sm" icon="swords" title={t.fightMissing} onClick={() => showToast(t.fightMissing)} disabled={busy}>
                          {t.fight}
                        </Button>
                      ) : null;
                    })()}
                    {props.distributeHref && (
                      <ConfirmButton variant="secondary" size="sm" icon="hand-coins" confirmLabel={t.plunderConfirm} onConfirm={() => plunder(current)} busy={busy}>
                        {t.plunder}
                      </ConfirmButton>
                    )}
                    <ConfirmButton variant="danger" size="sm" icon="trash" confirmLabel={t.deleteConfirm} onConfirm={() => remove(current)} busy={busy}>
                      {t.delete}
                    </ConfirmButton>
                  </div>
                )}
              </div>
              <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-secondary">
                {current.payload.type && <span className="font-medium text-fg">{t.types[current.payload.type]}</span>}
                {current.payload.worldId ? (
                  <WorldLink graph={graph} id={current.payload.worldId} labels={dictionary.world} types={dictionary.codex.types} codexHref={props.codexHref} shared={current.visibility !== 'gm'} />
                ) : (
                  <span className="text-fg-muted">{t.noLocation}</span>
                )}
                {((graph && current.payload.merchant.worldId) || current.payload.merchant.name) && (
                  <span className="inline-flex items-center gap-1">
                    <span className="text-fg-muted">{t.merchant}:</span>
                    {current.payload.merchant.worldId && (graph?.byId.has(current.payload.merchant.worldId) || !current.payload.merchant.name) ? (
                      <WorldLink graph={graph} id={current.payload.merchant.worldId} labels={dictionary.world} types={dictionary.codex.types} codexHref={props.codexHref} shared={current.visibility !== 'gm'} unknown={dictionary.world.unknownPerson} />
                    ) : (
                      current.payload.merchant.name
                    )}
                  </span>
                )}
              </p>
              {current.payload.description && <p className="whitespace-pre-line text-sm text-fg">{current.payload.description}</p>}
              {!current.payload.open && <Alert tone="warning">{t.closedHint}</Alert>}
            </header>

            <ShopCart
              key={current.id}
              shop={current}
              t={t}
              dictionary={dictionary}
              lang={props.lang}
              userId={props.userId}
              campaignId={props.campaignId}
              identity={identity}
              context={context}
              ownRecords={props.ownRecords}
              sources={props.sources}
              isDm={isDm}
              hasDocuments={hasDocuments}
              titleOf={(paperId) => titleOf(current, paperId)}
              onRead={(paperId) => void read(current, paperId)}
              reading={reading && !reading.paper ? reading.id : null}
            />

            {isDm && <ShopDecisions titleOf={(paperId) => titleOf(current, paperId)} shop={current} t={t} dictionary={dictionary} lang={props.lang} context={context} campaignId={props.campaignId} identity={identity} characterName={characterName} nameState={(id) => nameStateOf(id, context.namesUnread ? null : { has: isNamed }, props.records)} onChanged={reload} />}
            {isDm && <ShopJournal titles={titles} shop={current} t={t} dictionary={dictionary} lang={props.lang} context={context} campaignId={props.campaignId} identity={identity} characterName={characterName} isNamed={isNamed} onChanged={reload} />}
          </article>
        ) : (
          <p className="rounded-lg border border-line-subtle bg-surface p-6 text-sm text-fg-muted">{t.pickHint}</p>
        )}
      </section>
      {reading?.paper && (
        <ShopPaperReader
          reading={reading.paper}
          onClose={() => setReading(null)}
          lang={props.lang}
          dictionary={dictionary}
          isDm={isDm}
          campaignId={props.campaignId}
          campaignPublicId={props.campaignPublicId}
          keys={context.keys}
          identity={identity}
          records={props.records}
          ownCharacterIds={props.ownRecords.map((record) => record.id)}
          graph={graph}
          codexHref={props.codexHref}
          questsHref={props.questsHref}
          characterNames={nameById}
        />
      )}
    </div>
  );
}

/** Price label: copper as the campaign's standard coins */
export function priceLabel(copper: number, context: ShopContext, dictionary: Dictionary, lang: string): string {
  if (copper === 0) return dictionary.shops.free;
  return formatPurse(copperToCoins(copper, context.book), context.book, dictionary.currencies, lang);
}

export function stageLabel(context: ShopContext, dictionary: Dictionary, id: string | undefined): string | null {
  const stage = id ? context.stages.find((entry) => entry.id === id) : undefined;
  return stage ? stageName(stage, dictionary.itemConditions.stages) : null;
}

export const categoryLabel = (t: ShopLabels, category: ShopCategory) => t.categories[category];

interface JournalProps {
  /** Titles of documents by id */
  titles: ReadonlyMap<string, string>;
  shop: OpenShop;
  t: ShopLabels;
  dictionary: Dictionary;
  lang: string;
  context: ShopContext;
  campaignId: string;
  identity: Identity;
  characterName: (id: string) => string;
  isNamed: (id: string) => boolean;
  onChanged: () => Promise<void>;
}

/** DM roles: cash, notes and the trade journal with undo */
function ShopJournal(props: JournalProps) {
  const { shop, t, dictionary, context } = props;
  const secret = shop.secret?.payload ?? null;
  /** Without room a paper that comes back stays with the DM roles */
  const shelfRoom = hasShelfRoom(shop.payload, shop.secret?.payload ?? {});
  const [undoing, setUndoing] = useState<{ event: ShopEvent; preview: UndoPreview | null; loading: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const price = (copper: number) => priceLabel(copper, context, dictionary, props.lang);
  const lineText = (line: ShopEvent['bought'][number]) => {
    const stage = stageLabel(context, dictionary, line.condition);
    return `${line.quantity} x ${line.stockId ? (shop.payload.stock.find((entry) => entry.id === line.stockId)?.name ?? context.itemLabel(line.ref)) : context.itemLabel(line.ref)}${stage ? ` (${stage})` : ''}`;
  };
  // Old repairs keep the names of their stages while item conditions are off
  const stages = recordedStages(context.conditions);
  const stageText = (id: string | undefined) => {
    const stage = id ? stages.find((entry) => entry.id === id) : defaultStage(context.stages.length > 0 ? context.stages : stages);
    return stage ? stageName(stage, dictionary.itemConditions.stages) : '';
  };
  const repairText = (line: RepairRecord) => {
    const text = line.to
      ? formatMessage(t.repairLine, { count: line.quantity, item: context.itemLabel(line.ref), from: stageText(line.from), to: stageText(line.to) })
      : formatMessage(t.repairAsked, { count: line.quantity, item: context.itemLabel(line.ref), from: stageText(line.from), target: stageText(line.target) });
    return line.roll ? `${text} (${formatMessage(t.repairRoll, { total: line.roll.total, dc: line.roll.dc })})` : text;
  };

  const paperText = (documentId: string | null) => {
    const title = props.titles.get(documentId ?? '');
    return title ? formatMessage(t.papers.named, { title }) : t.papers.one;
  };
  const takerName = (to: string) => (to.startsWith('c:') ? props.characterName(to.slice(2)) : (context.parties.find((party) => party.id === to.slice(2))?.name ?? t.unknown));
  // Trades and papers taken along in one list, newest first
  const lines: ({ event: ShopEvent; at: string } | { taken: PlunderRecord; at: string })[] = [...(secret?.journal ?? []).map((event) => ({ event, at: event.at })), ...(secret?.plundered ?? []).map((taken) => ({ taken, at: taken.at }))].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  /** Whoever left the campaign stays unnamed for good, their trades can still be undone */
  const unnamed = (event: ShopEvent) => !props.isNamed(event.characterId) && playersUnread() !== null;

  const startUndo = async (event: ShopEvent) => {
    setUndoing({ event, preview: null, loading: true });
    try {
      const preview = await previewUndo(props.campaignId, context.keys, props.identity, event.characterId, event);
      setUndoing({ event, preview, loading: false });
    } catch (err) {
      console.error('[shops] Checking the undo failed:', err);
      setUndoing({ event, preview: null, loading: false });
    }
  };

  const undo = async (moneyOnly: boolean) => {
    if (!undoing?.preview) return;
    setBusy(true);
    try {
      await undoShopTrade(props.campaignId, shop.id, undoing.event, undoing.preview, moneyOnly, context.keys, props.identity);
      showToast(t.undone);
      setUndoing(null);
      await props.onChanged();
    } catch (err) {
      if (err instanceof PaperMovedError) {
        showToast(t.papers.undoMoved, 'warning');
        return void startUndo(undoing.event);
      }
      console.error('[shops] Undoing the trade failed:', err);
      showToast(t.undoFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 border-t border-line-subtle pt-4" aria-labelledby="shop-journal">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="shop-journal" className="font-serif text-base font-bold text-heading">
          {t.journal}
        </h3>
        <p className="text-xs text-fg-secondary">
          {t.cash}: {secret?.cash === null || !secret ? t.cashUnlimited : secret.cash === 0 ? t.cashEmpty : price(secret.cash)}
        </p>
      </div>
      {secret?.notes && <p className="whitespace-pre-line rounded-md border border-line-subtle bg-surface-sunken p-3 text-xs text-fg-secondary">{secret.notes}</p>}
      {lines.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.journalEmpty}</p>
      ) : (
        <ul className="space-y-2">
          {lines.map((line) => {
            if ('taken' in line)
              return (
                <li key={line.taken.id} className="space-y-1 rounded-md border border-line-subtle bg-surface-sunken p-3 text-sm">
                  <p className="text-right text-2xs text-fg-muted">{new Date(line.at).toLocaleString(props.lang)}</p>
                  <p className="text-xs text-fg-secondary">{formatMessage(t.papers.taken, { items: line.taken.papers.map((paper) => formatMessage(t.papers.takenBy, { paper: paperText(paper.documentId), name: takerName(paper.to) })).join(', ') })}</p>
                </li>
              );
            const { event } = line;
            return (
            <li key={event.id} className="space-y-1 rounded-md border border-line-subtle bg-surface-sunken p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-heading">{props.characterName(event.characterId)}</span>
                <span className="flex items-center gap-2 text-2xs text-fg-muted">
                  {new Date(event.at).toLocaleString(props.lang)}
                  {event.status !== 'booked' && <Tag variant={event.status === 'declined' ? 'danger' : 'neutral'}>{t.statuses[event.status]}</Tag>}
                </span>
              </div>
              {event.bought.length > 0 && <p className="text-xs text-fg-secondary">{formatMessage(t.journalBought, { items: event.bought.map(lineText).join(', ') })}</p>}
              {event.sold.length > 0 && <p className="text-xs text-fg-secondary">{formatMessage(t.journalSold, { items: event.sold.map(lineText).join(', ') })}</p>}
              {event.papers && <p className="text-xs text-fg-secondary">{formatMessage(t.papers.line, { items: event.papers.map((paper) => paperText(paper.documentId)).join(', ') })}</p>}
              {event.repaired && <p className="text-xs text-fg-secondary">{formatMessage(t.journalRepaired, { items: event.repaired.map(repairText).join(', ') })}</p>}
              {event.status === 'booked' && event.returnId && !event.returned && <p className="text-2xs text-warning">{t.repairPending}</p>}
              <p className="text-xs text-fg">{event.total >= 0 ? formatMessage(t.journalPaid, { amount: price(event.total) }) : formatMessage(t.journalReceived, { amount: price(-event.total) })}</p>
              {event.reason && <p className="text-2xs text-danger">{t.reasons[event.reason]}</p>}
              {event.status === 'booked' && undoing?.event.id !== event.id && (
                <Button variant="ghost" size="sm" icon="undo" onClick={() => void startUndo(event)} disabled={busy || unnamed(event)}>
                  {t.undo}
                </Button>
              )}
              {event.status === 'booked' && unnamed(event) && <p className="text-2xs text-warning">{dictionary.ui.nameUnread}</p>}
              {undoing?.event.id === event.id && (
                <div className="space-y-2 rounded-md border border-warning-line bg-warning-surface p-3">
                  {undoing.loading ? (
                    <p className="text-xs text-fg-muted">{t.undoChecking}</p>
                  ) : !undoing.preview ? (
                    <p className="text-xs text-danger">{t.undoMissing}</p>
                  ) : (
                    <>
                      <p className="text-xs text-fg">{t.undoIntro}</p>
                      {event.papers && (
                        <p className={`text-xs ${undoing.preview.papersGone || !shelfRoom ? 'text-warning' : 'text-fg'}`}>
                          {formatMessage(undoing.preview.papersGone ? t.papers.undoGone : shelfRoom ? t.papers.undoBack : t.papers.undoFull, { name: props.characterName(event.characterId) })}
                        </p>
                      )}
                      {undoing.preview.missingItems.length > 0 && (
                        <p className="text-xs text-warning">{formatMessage(t.undoMissingItems, { items: undoing.preview.missingItems.map((item) => `${item.quantity} x ${context.itemLabel(item.ref)}`).join(', ') })}</p>
                      )}
                      {undoing.preview.missingCoins && <p className="text-xs text-warning">{t.undoMissingCoins}</p>}
                    </>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {undoing.preview && (
                      <>
                        <Button variant="primary" size="sm" icon="undo" busy={busy} onClick={() => void undo(false)}>
                          {t.undoFull}
                        </Button>
                        <Button variant="secondary" size="sm" icon="coins" disabled={busy} onClick={() => void undo(true)}>
                          {t.undoMoneyOnly}
                        </Button>
                      </>
                    )}
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setUndoing(null)}>
                      {t.undoCancel}
                    </Button>
                  </div>
                </div>
              )}
            </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default withRules(ShopsApp);
