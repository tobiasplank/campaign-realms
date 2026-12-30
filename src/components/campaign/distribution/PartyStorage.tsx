/**
 * Party storage on a party card (phase P2c). DM roles and the party's
 * members see what the party holds. Members ask to take things out (a DM
 * role or the leader decides) and put things in from their character's
 * inventory on the sheet. The leader hands out through the distribution
 * wizard. Who joined later gets the keys of older entries from another
 * browser (`ChestKeys`); until then the storage says that it is incomplete.
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import Tag from '../../base/Tag';
import type { PaperModules } from '../../documents/SheetPapers';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import type { Locale } from '../../../i18n';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { loadCurrencyBook } from '../../../lib/campaign/currencyStore';
import type { CurrencyBook, Purse } from '../../../lib/campaign/currency';
import { holdingsCover, negateLine, withKnownDetails, type Holdings, type ItemChange } from '../../../lib/campaign/inventory';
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
import { showToast } from '../../../lib/ui/toast';
import { CoinStacks } from '../currency/CoinPurse';
import PurseView from '../currency/PurseView';
import { loadItemTexts, type ItemTexts } from './itemTexts';
import TransferForm from './TransferForm';
import { useChestGap } from './useChestGap';
import { activeStages, defaultStage } from '../../../lib/items/conditions';
import { loadConditionSettings } from '../../../lib/items/conditionStore';

const PartyDocuments = later(() => import('../../documents/PartyDocuments'), { start: 'seen' });
const HeldItems = later(() => import('./HeldItems'));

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
      setLoaded(await load());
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

  const requestWithdrawal = async (characterId: string, coins: Purse, items: ItemChange[], reason: string) => {
    const keys = await ensureCampaignKeys(campaignId, identity);
    const response = await fetchInventory(campaignId, [characterId], [partyId]);
    await recordPartyTransfer(campaignId, keys, identity, response, partyId, 'withdrawal', [{ characterId, coins, items }], reason);
    showToast(t.requested);
    setAsking(false);
    reload();
  };

  if (failed && !loaded) return <p className="text-2xs text-warning">{t.failed}</p>;
  if (!loaded) {
    return (
      <p className="flex items-center gap-2 text-2xs text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.loading}
      </p>
    );
  }

  const { holdings, book, texts, entries, gap } = loaded;
  const { labelOf } = texts;
  const empty = Object.keys(holdings.coins).length === 0 && holdings.items.length === 0;
  const requests = entries.filter((opened) => opened.entry.status === 'pending' && opened.entry.partyId && opened.change.kind === 'withdrawal' && entryValid(opened, entries, book));
  // Deposits count once a DM browser checked them (audit WP-05c)
  const checks = entries.filter((opened) => opened.entry.status === 'applied' && opened.entry.checkState === 'waiting' && opened.entry.partyId && opened.change.kind === 'deposit');
  // Lines of a transfer carry no descriptions; what the chest holds or ever got does
  const known = [...holdings.items, ...entries.flatMap(({ change }) => change.items)];
  const shownWith = { texts, book, dictionary, lang };
  const decides = isDm || isLeader;
  // With entries missing only DMs go on: for everyone else the shown amount decides nothing, not even that it is too little
  const goesOn = gap === null || (isDm && gap === 'unreadable');
  const handOutHref = `${campaignPlayersPath(props.campaignPublicId)}/distribute${isDm ? '' : `?party=${partyId}`}`;

  return (
    <div className="space-y-3 rounded-lg border border-line-subtle bg-surface-sunken p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-xs font-semibold text-fg-secondary">
          <Icon name="emblem-chest" size={32} className="text-gold" />
          {t.heading}
        </p>
        <div className="flex flex-wrap gap-2">
          {ownCharacters.length > 0 && !empty && !asking && (
            <Button size="sm" variant="ghost" icon="minus" onClick={() => setAsking(true)}>
              {t.withdraw}
            </Button>
          )}
          {decides && !empty && goesOn && (
            <a className="realm-btn realm-btn--secondary realm-btn--sm" href={handOutHref}>
              <Icon name="users" />
              {t.handOut}
            </a>
          )}
        </div>
      </div>

      {gap && (
        <Alert tone="warning">
          <p>{gapText(gap)}</p>
        </Alert>
      )}
      {empty && !gap && <p className="text-2xs text-fg-muted">{props.modules.handouts ? t.noItems : t.empty}</p>}
      {Object.keys(holdings.coins).length > 0 && <PurseView coins={holdings.coins} book={book} labels={dictionary.currencies} lang={lang} />}
      <HeldItems items={holdings.items} countText={t.inStorage} withdraw={{ characters: ownCharacters, onWithdraw: requestWithdrawal }} {...shownWith} />

      {ownCharacters.length > 0 && <p className="text-2xs text-fg-muted">{t.depositHint}</p>}

      {asking && (
        <TransferForm
          title={t.withdrawTitle}
          hint={t.withdrawHint}
          source={holdings}
          book={book}
          labelOf={labelOf}
          targets={ownCharacters}
          targetLabel={t.character}
          submitLabel={t.submitWithdraw}
          heldLabel={t.inStorage}
          dictionary={dictionary}
          onCancel={() => setAsking(false)}
          onSubmit={requestWithdrawal}
        />
      )}

      {checks.length > 0 && (
        <div className="space-y-2">
          <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.waitingChecks}</p>
          <ul className="space-y-2">
            {checks.map((opened) => {
              const [characterId, line] = Object.entries(opened.change.transfer ?? {})[0] ?? ['', { coins: {}, items: [] }];
              const given = negateLine(line);
              return (
                <li key={opened.entry.id} className="space-y-2 rounded-md border border-line-subtle bg-surface p-2 text-xs text-fg">
                  <p>{formatMessage(t.depositFrom, { character: props.nameOf(characterId) })}</p>
                  {Object.keys(given.coins).length > 0 && <CoinStacks noTotal purse={given.coins} book={book} labels={dictionary.currencies} lang={lang} />}
                  <HeldItems items={withKnownDetails(given.items, known)} {...shownWith} />
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {requests.length > 0 && (
        <div className="space-y-2">
          <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.requests}</p>
          <ul className="space-y-2">
            {requests.map((opened) => {
              const distributionId = opened.entry.distributionId ?? '';
              const [characterId, line] = Object.entries(opened.change.transfer ?? {})[0] ?? ['', { coins: {}, items: [] }];
              const mine = opened.entry.authorId === identity.userId;
              return (
                <li key={opened.entry.id} className="space-y-2 rounded-md border border-line-subtle bg-surface p-2 text-xs text-fg">
                  <p>{formatMessage(t.requestFrom, { character: props.nameOf(characterId) })}</p>
                  {Object.keys(line.coins).length > 0 && <CoinStacks noTotal purse={line.coins} book={book} labels={dictionary.currencies} lang={lang} />}
                  <HeldItems items={withKnownDetails(line.items, known)} {...shownWith} />
                  {opened.change.reason && <p className="text-2xs text-fg-muted">{opened.change.reason}</p>}
                  {goesOn && !covers(loaded, opened) && <p className="text-2xs text-warning">{t.notEnough}</p>}
                  <div className="flex flex-wrap justify-end gap-2">
                    {decides && (
                      <>
                        {gap === 'unreadable' && isDm ? (
                          <ConfirmButton variant="primary" icon="check" confirmLabel={t.approveAnyway} busy={busy === `ok:${distributionId}`} disabled={busy !== null || !covers(loaded, opened)} onConfirm={() => approve(distributionId, gap)}>
                            {t.approve}
                          </ConfirmButton>
                        ) : (
                          <Button size="sm" variant="primary" icon="check" busy={busy === `ok:${distributionId}`} disabled={busy !== null || gap !== null || !covers(loaded, opened)} onClick={() => void approve(distributionId, gap)}>
                            {t.approve}
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" icon="close" disabled={busy !== null} onClick={() => void act(`no:${distributionId}`, () => decidePartyRequest(campaignId, distributionId, 'declined'), t.declined)}>
                          {t.decline}
                        </Button>
                      </>
                    )}
                    {mine && !decides && <Tag variant="warning">{t.pendingOwn}</Tag>}
                    {mine && (
                      <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void act(`back:${distributionId}`, () => decidePartyRequest(campaignId, distributionId, 'withdrawn'), t.withdrawn)}>
                        {t.withdrawRequest}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {props.modules.handouts && <PartyDocuments campaignId={campaignId} campaignPublicId={props.campaignPublicId} identity={identity} isDm={isDm} modules={props.modules} partyId={partyId} lang={lang} dictionary={dictionary} />}
    </div>
  );
}
