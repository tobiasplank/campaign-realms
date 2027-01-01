/**
 * Shops (phase H, plan 20261212_plan_alpha_launch section 15; redesign, plan
 * 20261230_plan_redesign_foundation.md): the shops of a campaign with
 * merchant, location, stock and prices. Players pick one of their characters,
 * fill a cart (buy, sell, repair, haggle) and send it as a request; an open
 * DM browser books it (ShopAutomat). DM roles write shops, see cash and the
 * last deals and undo them. What is open, where the back button leads and
 * every write of a shop stand here, the views in PlayerShops and ShopDesk.
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { withRules } from '../base/withRules';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Button from '../base/Button';
import { LoadingNote } from '../base/Placeholder';
import { useBackStep } from '../base/useBackStep';
import { useUnsaved } from '../base/useUnsaved';
import IdentityGate from '../identity/IdentityGate';
import { WorldLink } from '../world/WorldLink';
import { fightHref, rememberFightLabel } from '../world/fightLinks';
import { loadWhereabouts, loadWorldSecrets, type OpenWorldSecret } from '../../lib/world';
import { keptPlaceKey } from '../../lib/quests/board';
import { placeKeys } from '../../lib/quests/placeKeys';
import { storeLootPrefill } from '../../lib/items/lootPrefill';
import { useWorldGraph } from '../world/useWorldGraph';
import type { ShopDraft } from './ShopEditor';
import type { ShopViewProps } from './PlayerShops';
import { merchantName } from './context';
import { useRoom } from './useRoom';
import { useShopContext } from './useShopContext';
import { useViewScroll } from './useViewScroll';
import AiTag from '../campaign/assistant/AiTag';
import HeaderPart from '../campaign/workspace/HeaderPart';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';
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
import { ContentRequestError } from '../../lib/campaignContent/client';
import type { CampaignCharacterRecord, CharacterRecord } from '../../lib/characters/wire';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { ContentSource } from '../../lib/rules/srd521/content';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showFailure, showToast } from '../../lib/ui/toast';
import { describedStock } from '../../lib/shops/describedStock';
import { plunderShop } from '../../lib/shops/order';
import type { ShelfReading } from '../../lib/shops/shelfCopies';
import { shelfPapers, type BaseStockLine, type StockLine } from '../../lib/shops/shop';
import { deleteShop, fetchShopRecipients, loadShops, restockFromBase, saveShop, shopRows, updateShop, type OpenShop, type ShopRecipients } from '../../lib/shops';
import FormerNote from '../campaign/former/FormerNote';
import '../../styles/shops.css';

// Loaded when they are shown (fix plan S8); the view of the reader's role comes while the shops load
const PlayerShops = later(() => import('./PlayerShops'), { spinner: true });
const ShopDesk = later(() => import('./ShopDesk'), { spinner: true });
const ShopEditor = later(() => import('./ShopEditor'), { spinner: true });
const ShopMore = later(() => import('./ShopMore'));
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

const LIVE_TABLES = ['campaign_content', 'campaign_party_members'] as const;

function ShopsApp(props: ShopsAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Shops {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

/** The open shop stands in the address, so a reload keeps it */
function showInAddress(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('shop', id);
  else url.searchParams.delete('shop');
  window.history.replaceState(window.history.state, '', url);
}

function Shops(props: ShopsAppProps & { identity: Identity; dictionary: Dictionary }) {
  const { dictionary, identity, isDm } = props;
  const t = dictionary.shops;
  const place = useRef<HTMLDivElement>(null);
  const room = useRoom(place) ?? 'one';
  const [shops, setShops] = useState<OpenShop[] | null>(null);
  const [recipients, setRecipients] = useState<ShopRecipients | null>(null);
  const { keys: campaignKeys, failed: keysFailed } = useCampaignKeys(props.campaignId, identity);
  const { context, failed: contextFailed } = useShopContext({ campaignId: props.campaignId, keys: campaignKeys, identity, records: props.records, sources: props.sources, lang: props.lang, dictionary });
  const [loadFailed, setFailed] = useState(false);
  const failed = loadFailed || keysFailed || contextFailed;
  const [query, setQuery] = useState('');
  /** Searched for in one shop; another one starts anew */
  const [ware, setWare] = useState({ shop: '', text: '' });
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(window.location.search).get('shop'));
  const [editing, setEditing] = useState<{ shop: OpenShop | null } | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [more, setMore] = useState(false);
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
    if (isDm) ShopDesk.preload();
    else PlayerShops.preload();
  }, [isDm]);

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
  const hasQuests = props.questsHref !== null;
  const loadProtection = useMemo(() => (hasQuests && keys ? async () => (await import('../../lib/quests/questMarks')).loadQuestProtection(props.campaignId, keys, identity) : null), [hasQuests, keys, identity, props.campaignId]);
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

  // Beside the list there is room for a shop from the start
  const current = shops?.find((shop) => shop.id === selected) ?? (room === 'three' ? (shops?.[0] ?? null) : null);
  const hasCart = cartOpen && room === 'one' && current !== null;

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
    setCartOpen(false);
    showInAddress(id);
  };

  // The back button leads from a form, the cart or a shop to where it was opened, not out of the shops
  const unsaved = useUnsaved(editing, () => setEditing(null), dictionary.ui.close);
  const isInside = room !== 'three' && current !== null;
  useViewScroll(place, [isInside, hasCart, editing !== null].filter(Boolean).length);
  useBackStep(editing !== null || isInside, () => {
    if (editing !== null) return unsaved.leave() || isInside;
    if (hasCart) {
      setCartOpen(false);
      return true;
    }
    select(null);
    return false;
  });
  // The step before still names what was opened from it: the address says what shows now
  const showing = useRef(selected);
  showing.current = selected;
  useEffect(() => {
    let wait = 0;
    const back = () => {
      wait = window.setTimeout(() => showInAddress(showing.current));
    };
    window.addEventListener('popstate', back);
    return () => {
      window.removeEventListener('popstate', back);
      window.clearTimeout(wait);
    };
  }, []);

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
      setMore(false);
      select(null);
      await reload();
    } catch (err) {
      console.error('[shops] Deleting the shop failed:', err);
      showToast(t.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const toggleOpen = async (shop: OpenShop, open: boolean) => {
    if (!context) return;
    setBusy(true);
    try {
      await updateShop(props.campaignId, shop.id, (payload, secret) => ({ shop: { ...payload, open }, secret }), context.keys, identity);
      showToast(open ? t.nowOpen : t.nowClosed);
      await reload();
    } catch (err) {
      console.error('[shops] Opening or closing the shop failed:', err instanceof Error ? err.name : 'unknown');
      showToast(t.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const lineOf = (shop: OpenShop) => {
    const { payload } = shop;
    const { merchant } = payload;
    const link = (id: string, unknown?: string) => <WorldLink graph={graph} id={id} labels={dictionary.world} types={dictionary.codex.types} codexHref={props.codexHref} shared={shop.visibility !== 'gm'} unknown={unknown} short />;
    const isLinked = merchant.worldId !== null && graph !== null && (graph.byId.has(merchant.worldId) || !merchant.name);
    const parts: ReactNode[] = [
      payload.type && t.types[payload.type],
      payload.worldId && link(payload.worldId),
      merchant.worldId && isLinked ? link(merchant.worldId, dictionary.world.unknownPerson) : merchant.name,
      isDm && (payload.open ? t.isOpen : t.isClosed),
      isDm && shop.visibility === 'gm' && payload.show !== 'place' && t.isHidden,
    ].filter(Boolean);
    return (
      <>
        {parts.map((part, index) => (
          <Fragment key={index}>
            {index > 0 && ', '}
            {part}
          </Fragment>
        ))}{' '}
        <AiTag lang={props.lang} marked={payload.ai} onRemove={isDm ? () => removeAi(shop) : undefined} />
      </>
    );
  };

  const moreOf = (shop: OpenShop) => {
    const { merchant } = shop.payload;
    const secret = merchant.worldId ? personLinks.get(merchant.worldId)?.payload : undefined;
    const name = merchantName(shop, graph);
    return (
      <ShopMore
        shop={shop}
        merchant={name || t.theMerchant}
        dictionary={dictionary}
        fight={props.encountersHref ? { href: merchant.worldId ? fightHref(props.encountersHref, secret) : null, onLeave: () => rememberFightLabel(secret, name) } : null}
        onPlunder={props.distributeHref ? () => plunder(shop) : null}
        onToggle={(open) => toggleOpen(shop, open)}
        onDelete={() => remove(shop)}
        busy={busy}
        onClose={() => setMore(false)}
      />
    );
  };

  const content = () => {
    if (failed && !shops) return <Alert tone="danger">{t.loadFailed}</Alert>;
    if (!context || !shops) return <LoadingNote>{t.loading}</LoadingNote>;

    if (editing) {
      return (
        <div {...unsaved.watch}>
          <ShopEditor
            dictionary={dictionary}
            lang={props.lang}
            campaignId={props.campaignId}
            identity={identity}
            context={context}
            graph={graph}
            reloadGraph={reloadGraph}
            shop={editing.shop}
            documentsHref={props.documentsHref}
            taken={new Set(shops.flatMap((shop) => (shop.id === editing.shop?.id ? [] : Object.values(shop.secret?.payload.papers ?? {}))))}
            busy={busy || !recipients}
            onChanged={unsaved.watch.onChange}
            onCancel={unsaved.leave}
            onSave={(draft) => void save(draft, editing.shop)}
          />
        </div>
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

    const view: ShopViewProps = {
      shops,
      shop: current,
      room,
      graph,
      context,
      dictionary,
      lang: props.lang,
      campaignId: props.campaignId,
      identity,
      query,
      onQuery: setQuery,
      ware: current && ware.shop === current.id ? ware.text : '',
      onWare: (text) => setWare({ shop: current?.id ?? '', text }),
      onOpen: select,
      title: current?.payload.name,
      line: current && lineOf(current),
      onRead: (paperId) => current && void read(current, paperId),
      reading: reading && !reading.paper ? reading.id : null,
    };
    const count = shops.length === 1 ? (isDm ? t.countOne : t.knownOne) : formatMessage(isDm ? t.count : t.known, { count: shops.length });
    return (
      <>
        {!current && <HeaderPart place="line">{count}</HeaderPart>}
        {current && <FormerNote rows={shopRows(current)} isDm={isDm} className="mb-4" />}
        {isDm ? (
          <ShopDesk
            {...view}
            records={props.records}
            titles={titles}
            hasDocuments={hasDocuments}
            busy={busy}
            onEdit={() => setEditing({ shop: current })}
            onMore={() => setMore(true)}
            onRestock={() => current && void restock(current)}
            onNew={() => setEditing({ shop: null })}
            onChanged={reload}
          />
        ) : (
          <PlayerShops {...view} userId={props.userId} ownRecords={props.ownRecords} sources={props.sources} hasDocuments={hasDocuments} loadProtection={loadProtection} cartOpen={hasCart} onCart={setCartOpen} />
        )}
        {more && current && moreOf(current)}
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
      </>
    );
  };

  return (
    <div ref={place}>
      {content()}
      {unsaved.question}
    </div>
  );
}

export default withRules(ShopsApp);
