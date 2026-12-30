/**
 * The party's chest in its window (phase P2c, redesign step 19). DM roles and
 * the party's members see what the party holds. Members ask to take things out (a DM
 * role or the leader decides) and put things in from their character's
 * inventory on the sheet. The leader hands out through the distribution
 * wizard. Who joined later gets the keys of older entries from another
 * browser (`ChestKeys`); until then the storage says that it is incomplete.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import { LoadingNote } from '../../base/Placeholder';
import { later } from '../../base/Later';
import type { PaperModules } from '../../documents/SheetPapers';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import '../../../styles/play.css';
import '../../../styles/sheet.css';
import type { Locale } from '../../../i18n';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { loadCurrencyBook } from '../../../lib/campaign/currencyStore';
import type { CurrencyBook, Purse } from '../../../lib/campaign/currency';
import { holdingsCover, negateLine, itemKey, type Holdings, type ItemChange, type TransferLine } from '../../../lib/campaign/inventory';
import {
  approvePartyRequest,
  decidePartyRequest,
  isAlreadyDecided,
  entryValid,
  fetchInventory,
  holdingsOf,
  lacksChestKeys,
  openInventory,
  partyHolder,
  recordPartyTransfer,
  sendOnTop,
  type InventoryReader,
  type OpenedEntry,
} from '../../../lib/campaign/inventoryStore';
import { mayCount } from '../../../lib/campaign/distributionUnread';
import { campaignPlayersPath } from '../../../lib/campaign/paths';
import type { ContentSource } from '../../../lib/rules/srd521/content';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import type { CampaignModules } from '../../../types/database.types';
import { formatMessage } from '../../../lib/ui/format';
import { fly, FLIGHT_GAP_MS } from '../../../lib/ui/fly';
import { showToast } from '../../../lib/ui/toast';
import { CoinStacks, purseTotals } from '../currency/CoinPurse';
import { formatPurse, purseLines } from '../currency/labels';
import PortraitImage from '../../character/PortraitImage';
import { loadItemTexts, type ItemTexts } from './itemTexts';
import { itemsText } from './shared';
import type { ShareFace } from './ShareCard';
import { useChestGap } from './useChestGap';
import { activeStages, defaultStage } from '../../../lib/items/conditions';
import { loadConditionSettings } from '../../../lib/items/conditionStore';

const PartyDocuments = later(() => import('../../documents/PartyDocuments'), { start: 'seen' });
const HeldItems = later(() => import('./HeldItems'));
const TransferForm = later(() => import('./TransferForm'), { spinner: true });

interface PartyStorageProps {
  campaignId: string;
  campaignPublicId: string;
  identity: Identity;
  partyId: string;
  isDm: boolean;
  isLeader: boolean;
  /** The caller's active characters in this party */
  ownCharacters: { id: string; name: string }[];
  nameOf: (characterId: string) => string;
  faceOf: (characterId: string) => ShareFace | undefined;
  sources: ContentSource[];
  /** Papers lie in the chest too while the documents are switched on */
  modules: PaperModules & Pick<CampaignModules, 'handouts'>;
  dictionary: TranslationDictionary;
  lang: Locale;
}

interface Loaded {
  entries: OpenedEntry[];
  holdings: Holdings;
  book: CurrencyBook;
  texts: ItemTexts;
  /** Stage of items without one while conditions are on */
  stage: string | null;
  /** Not everything opens here: keys are on their way (`waiting`), or entries don't open (`unreadable`) */
  gap: 'waiting' | 'unreadable' | null;
  /** The number of the storage as it was read; an approval names it. None while keys are missing */
  changes: number | undefined;
}

/** Whether the storage still holds everything a request takes: two may ask for the same piece */
const covers = ({ holdings, stage }: Loaded, request: OpenedEntry): boolean => holdingsCover(holdings, request.change, stage);

const LIVE = ['campaign_inventory_entries', 'campaign_party_members'] as const;

export default function PartyStorage(props: PartyStorageProps) {
  const { campaignId, identity, partyId, isDm, isLeader, ownCharacters, dictionary, lang } = props;
  const t = dictionary.partyStorage;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const view = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(0);
  const reload = useCallback(() => setRun((value) => value + 1), []);
  useRealtime(campaignId, LIVE, reload, { throttleMs: 1500 });

  const load = async (): Promise<Loaded> => {
    const keys = await ensureCampaignKeys(campaignId, identity);
    const reader: InventoryReader = isDm ? { kind: 'dm', keys } : { kind: 'owner', identity };
    const [{ lacks, response }, { book }, texts, conditions] = await Promise.all([
      (async () => {
        const lacks = !isDm && (await lacksChestKeys(campaignId, partyId, identity.userId));
        return { lacks, response: await fetchInventory(campaignId, [], [partyId]) };
      })(),
      loadCurrencyBook(campaignId, keys, identity),
      loadItemTexts(campaignId, keys, identity, props.sources, dictionary, lang),
      loadConditionSettings(campaignId, keys, identity)
        .then((loaded) => loaded.settings)
        .catch(() => null),
    ]);
    const { entries, unread } = await openInventory(campaignId, response, reader);
    const changes = response.storageChanges?.[partyId];
    return {
      entries,
      holdings: holdingsOf(entries, partyHolder(partyId), book, undefined, conditions),
      book,
      texts,
      stage: defaultStage(activeStages(conditions))?.id ?? null,
      gap: lacks || changes === undefined ? 'waiting' : unread.some(({ entry }) => mayCount(entry)) ? 'unreadable' : null,
      changes,
    };
  };

  useChestGap(campaignId, partyId, identity.userId, loaded?.gap === 'waiting', reload);

  useEffect(() => {
    let active = true;
    load()
      .then((next) => {
        if (!active) return;
        setLoaded(next);
        setFailed(false);
      })
      .catch((err) => {
        console.error('[party storage] Loading failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts are fixed for the page; reload only for another party, role or signal
  }, [campaignId, identity, partyId, isDm, run]);

  /** Who decides about the chest reads what that means for them; only DM roles go on while entries don't open */
  const gapText = (gap: 'waiting' | 'unreadable') => (isLeader && !isDm ? t.gap[`${gap}Leader`] : t.gap[gap]);

  const act = async (key: string, work: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await work();
      showToast(done);
      reload();
    } catch (err) {
      if (isAlreadyDecided(err)) {
        showToast(t.alreadyDecided, 'info');
        return reload();
      }
      console.error('[party storage] Action failed:', err);
      showToast(t.actionFailed, 'danger');
    } finally {
      setBusy(null);
    }
  };

  // Read again right before: another request may have been approved meanwhile
  const approve = async (distributionId: string, seen: Loaded['gap']) => {
    setBusy(`ok:${distributionId}`);
    /** The storage's number while it still covers the request; `known` is the gap the member goes on with */
    const check = async (known: Loaded['gap']): Promise<number | null> => {
      const now = await load();
      setLoaded(now);
      const request = now.entries.find(({ entry }) => entry.distributionId === distributionId && entry.partyId && entry.status === 'pending');
      // Someone else decided it, or its author took it back
      const refusal = !request
        ? t.alreadyDecided
        : // Something stopped opening since the member looked
          now.gap && now.gap !== known
          ? gapText(now.gap)
          : !covers(now, request)
            ? t.notEnough
            : null;
      if (refusal === null && now.changes !== undefined) return now.changes;
      showToast(refusal ?? gapText('waiting'), 'warning');
      return null;
    };
    try {
      const changes = await check(seen);
      if (changes === null) return;
      // The storage changed in the same moment: look once more, and never go on by itself while entries don't open
      if (!(await sendOnTop(changes, (number) => approvePartyRequest(campaignId, distributionId, number), () => check(null)))) return;
      showToast(t.approved);
      const next = await load();
      await handOver(distributionId);
      setLoaded(next);
    } catch (err) {
      if (isAlreadyDecided(err)) {
        showToast(t.alreadyDecided, 'info');
        return reload();
      }
      console.error('[party storage] Approving failed:', err);
      showToast(t.actionFailed, 'danger');
    } finally {
      setBusy(null);
    }
  };

  /** What was approved flies from the chest to whoever asked, once it is really theirs */
  const handOver = async (distributionId: string) => {
    const line = Object.values(loaded?.entries.find(({ entry }) => entry.distributionId === distributionId)?.change.transfer ?? {})[0];
    const row = view.current?.querySelector(`[data-request="${CSS.escape(distributionId)}"]`);
    if (!line || !row) return;
    const taken = [...(Object.keys(line.coins).length > 0 ? ['.realm-coin-stack__discs'] : []), ...line.items.map((item) => `[data-row="${CSS.escape(itemKey(item))}"] .realm-item-symbol`)];
    await Promise.all(taken.slice(0, 4).map((place, index) => fly(view.current?.querySelector(place) ?? null, row.querySelector('[data-face]'), { delay: index * FLIGHT_GAP_MS })));
  };

  const requestWithdrawal = async (characterId: string, coins: Purse, items: ItemChange[], reason: string) => {
    const keys = await ensureCampaignKeys(campaignId, identity);
    const response = await fetchInventory(campaignId, [characterId], [partyId]);
    await recordPartyTransfer(campaignId, keys, identity, response, partyId, 'withdrawal', [{ characterId, coins, items }], reason);
    showToast(t.requested);
    setAsking(false);
    reload();
  };

  if (failed && !loaded) {
    return (
      <Alert tone="warning" action={<Button size="sm" onClick={reload}>{dictionary.srdEntry.retry}</Button>}>
        <p>{t.failed}</p>
      </Alert>
    );
  }
  if (!loaded) return <LoadingNote>{t.loading}</LoadingNote>;

  const { holdings, book, texts, entries, gap } = loaded;
  const { labelOf } = texts;
  const empty = Object.keys(holdings.coins).length === 0 && holdings.items.length === 0;
  const requests = entries.filter((opened) => opened.entry.status === 'pending' && opened.entry.partyId && opened.change.kind === 'withdrawal' && entryValid(opened, entries, book));
  // Deposits count once a DM browser checked them (audit WP-05c)
  const checks = entries.filter((opened) => opened.entry.status === 'applied' && opened.entry.checkState === 'waiting' && opened.entry.partyId && opened.change.kind === 'deposit');
  const decides = isDm || isLeader;
  // With entries missing only DMs go on: for everyone else the shown amount decides nothing, not even that it is too little
  const goesOn = gap === null || (isDm && gap === 'unreadable');
  const handsOut = decides && !empty && goesOn;
  const asks = ownCharacters.length > 0 && !empty;
  const handOutHref = `${campaignPlayersPath(props.campaignPublicId)}/distribute${isDm ? '' : `?party=${partyId}`}`;
  const coins = purseLines(holdings.coins, book);
  const total = coins.length > 1 ? purseTotals(coins, dictionary.currencies, lang) : [];
  /** "50 GP, 1 Healing Potion" */
  const thingsText = (line: TransferLine) => [formatPurse(line.coins, book, dictionary.currencies, lang), itemsText(line.items, labelOf, lang)].filter(Boolean).join(', ');

  if (asking) {
    return <TransferForm source={holdings} book={book} texts={texts} targets={ownCharacters} dictionary={dictionary} lang={lang} onCancel={() => setAsking(false)} onSubmit={requestWithdrawal} />;
  }
  return (
    <div ref={view} className="space-y-6">
      {gap && (
        <Alert tone="warning" title={t.gap.title}>
          <p>{gapText(gap)}</p>
        </Alert>
      )}
      {empty && !gap && (
        <div className="space-y-1">
          <h3 className="font-serif text-xl font-semibold text-heading">{props.modules.handouts ? t.noItems : t.empty}</h3>
          {ownCharacters.length > 0 && <p className="text-xs text-fg-secondary">{t.depositHint}</p>}
        </div>
      )}
      {coins.length > 0 && (
        <div className="flex flex-col items-center gap-2">
          <CoinStacks purse={holdings.coins} book={book} labels={dictionary.currencies} lang={lang} noTotal />
          {total.map((value) => value && <p key={value.key} className="text-center text-2xs text-fg-muted">{`${value.name ? `${dictionary.currencies.totalValue} · ${value.name}` : dictionary.currencies.totalValue}: ${value.text}`}</p>)}
        </div>
      )}
      <HeldItems items={holdings.items} countText={t.inStorage} withdraw={{ characters: ownCharacters, onWithdraw: requestWithdrawal }} texts={texts} book={book} dictionary={dictionary} lang={lang} />

      {props.modules.handouts && <PartyDocuments campaignId={campaignId} campaignPublicId={props.campaignPublicId} identity={identity} isDm={isDm} modules={props.modules} partyId={partyId} lang={lang} dictionary={dictionary} />}

      {requests.length > 0 && (
        <section className="space-y-2">
          <h3 className="font-serif text-xl font-semibold text-heading">{t.requests}</h3>
          <ul className="realm-surface realm-list-rule px-4">
            {requests.map((opened) => {
              const distributionId = opened.entry.distributionId ?? '';
              const [characterId, line] = Object.entries(opened.change.transfer ?? {})[0] ?? ['', { coins: {}, items: [] }];
              const mine = opened.entry.authorId === identity.userId;
              const things = thingsText(line);
              const deciding = busy !== null;
              return (
                <li key={opened.entry.id} data-request={distributionId} className="py-3">
                  <div className="flex items-start gap-3">
                    <Face face={props.faceOf(characterId)} />
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-semibold text-fg">{formatMessage(t.requestFrom, { character: props.nameOf(characterId) })}</p>
                      <p className="break-words text-xs text-fg-secondary">{opened.change.reason ? formatMessage(t.withReason, { things, reason: opened.change.reason }) : things}</p>
                      {mine && !decides && <p className="mt-0.5 text-2xs text-fg-muted">{t.pendingOwn}</p>}
                      {goesOn && !covers(loaded, opened) && <p className="mt-0.5 text-2xs text-warning">{t.notEnough}</p>}
                    </div>
                  </div>
                  <div className="-mr-2 flex flex-wrap justify-end gap-x-1">
                    {mine && (
                      <Button size="sm" variant="ghost" disabled={deciding} onClick={() => void act(`back:${distributionId}`, () => decidePartyRequest(campaignId, distributionId, 'withdrawn'), t.withdrawn)}>
                        {t.withdrawRequest}
                      </Button>
                    )}
                    {decides && (
                      <>
                        <Button size="sm" variant="danger" disabled={deciding} onClick={() => void act(`no:${distributionId}`, () => decidePartyRequest(campaignId, distributionId, 'declined'), t.declined)}>
                          {t.decline}
                        </Button>
                        {gap === 'unreadable' && isDm ? (
                          <ConfirmButton variant="ghost" confirmLabel={t.approveAnyway} busy={busy === `ok:${distributionId}`} disabled={deciding || !covers(loaded, opened)} onConfirm={() => approve(distributionId, gap)}>
                            {t.approve}
                          </ConfirmButton>
                        ) : (
                          <Button size="sm" variant="ghost" busy={busy === `ok:${distributionId}`} disabled={deciding || gap !== null || !covers(loaded, opened)} onClick={() => void approve(distributionId, gap)}>
                            {t.approve}
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {checks.length > 0 && (
        <section className="space-y-2">
          <h3 className="font-serif text-xl font-semibold text-heading">{t.waitingChecks}</h3>
          <ul className="realm-surface realm-list-rule px-4">
            {checks.map((opened) => {
              const [characterId, line] = Object.entries(opened.change.transfer ?? {})[0] ?? ['', { coins: {}, items: [] }];
              return (
                <li key={opened.entry.id} className="flex items-start gap-3 py-3">
                  <Face face={props.faceOf(characterId)} />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold text-fg">{formatMessage(t.depositFrom, { character: props.nameOf(characterId) })}</p>
                    <p className="break-words text-xs text-fg-secondary">{thingsText(negateLine(line))}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {(handsOut || asks) && (
        <div className="space-y-2 text-center">
          {ownCharacters.length > 0 && <p className="text-2xs text-fg-muted">{t.depositHint}</p>}
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            {asks && (
              <Button variant={handsOut ? 'ghost' : 'primary'} className={handsOut ? undefined : 'min-w-60'} onClick={() => setAsking(true)}>
                {t.withdraw}
              </Button>
            )}
            {handsOut && (
              <a className="realm-btn realm-btn--primary min-w-60" href={handOutHref}>
                {t.handOut}
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Face({ face }: { face: ShareFace | undefined }) {
  return (
    <span data-face className="shrink-0">
      <PortraitImage portrait={face?.portrait ?? null} art={face?.art} alt="" className="realm-picture-rows__picture" />
    </span>
  );
}
