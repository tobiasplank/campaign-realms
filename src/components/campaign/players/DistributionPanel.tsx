/**
 * Distribution (plan 20261211, section 3, phase P2c): DM roles give or take
 * Experience Points, gold and items for whole parties or single characters
 * at once. XP go into the advancement ledger; gold and items into the
 * inventory ledger, one entry per character, so nobody learns what the
 * others received. Changes by DM roles count at once.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import NumberField from '../../base/NumberField';
import NumberStepper from '../../base/NumberStepper';
import SearchField from '../../base/SearchField';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import RecipientPicker from '../shared/RecipientPicker';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Locale } from '../../../i18n';
import type { Identity } from '../../../lib/crypto/identity';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { ADVANCEMENT_LIMITS, addLedgerEntry } from '../../../lib/campaign/advancements';
import { loadLedger, notifyAdvancement, updateLedger } from '../../../lib/campaign/advancementStore';
import { INVENTORY_LIMITS, applyInventoryChanges, type ItemChange } from '../../../lib/campaign/inventory';
import { countingChanges, fetchInventory, openInventory, recordInventoryChanges, InventoryError, type ChangeDraft } from '../../../lib/campaign/inventoryStore';
import {
  CURRENCY_LIMITS,
  STANDARD_CURRENCY,
  activeCoins,
  coinKey,
  currencyOf,
  defaultCurrencyBook,
  largestCoins as largestOf,
  splitPurse,
  takeFromPurse,
  type CurrencyBook,
  type Purse,
} from '../../../lib/campaign/currency';
import { loadCurrencyBook } from '../../../lib/campaign/currencyStore';
import CoinIcon from '../currency/CoinIcon';
import { coinAbbr, coinName, currencyName, formatPurse } from '../currency/labels';
import { fetchRoster } from '../../../lib/campaign/roster';
import type { CampaignCharacterRules } from '../../../lib/campaign/rules';
import { loadCampaignContext } from '../../../lib/characters/campaignCheck';
import { characterContentSources } from '../../../lib/campaignContent/characterContent';
import { createRulesContent, type ContentSource } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { xpForLevel } from '../../../lib/rules/srd521/advancement';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { createRulesLabels } from '../../character/labels';
import type { PartyData } from '../workspace/CampaignParties';
import type { AdvancementCharacter } from './AdvancementManager';

interface DistributionPanelProps {
  campaignId: string;
  identity: Identity;
  rules: CampaignCharacterRules;
  characters: AdvancementCharacter[];
  parties: PartyData;
  sources: ContentSource[];
  /** Starting equipment of each character's sheet, for taking coins with change */
  startingEquipment: ReadonlyMap<string, CharacterSheet['equipment']>;
  dictionary: TranslationDictionary;
  lang: Locale;
}

type Direction = 'give' | 'take';
type GoldMode = 'each' | 'split';
type ItemRow = ItemChange & { key: string; label: string };

const MATCHES_SHOWN = 8;

export default function DistributionPanel({ campaignId, identity, rules, characters, parties, sources, startingEquipment, dictionary, lang }: DistributionPanelProps) {
  const t = dictionary.distribution;
  const c = dictionary.currencies;
  const isXp = rules.advancement === 'xp';
  const [selected, setSelected] = useState<string[]>([]);
  const [inactive, setInactive] = useState<ReadonlySet<string>>(new Set());
  const [direction, setDirection] = useState<Direction>('give');
  const [xp, setXp] = useState<number | null>(null);
  const [book, setBook] = useState<CurrencyBook>(defaultCurrencyBook);
  const [currencyId, setCurrencyId] = useState(STANDARD_CURRENCY);
  const [coins, setCoins] = useState<Record<string, number | null>>({});
  const [goldMode, setGoldMode] = useState<GoldMode>('each');
  const [items, setItems] = useState<ItemRow[]>([]);
  const [search, setSearch] = useState('');
  const [freeText, setFreeText] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [itemOptions, setItemOptions] = useState<{ ref: string; label: string }[]>([]);

  // Items every character may hold: SRD items and campaign items unlocked for all characters
  useEffect(() => {
    let active = true;
    (async () => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const context = await loadCampaignContext(campaignId, keys, identity);
      const content = createRulesContent(
        characterContentSources(sources, context.library.ruleset.manifest, context.library.entries, context.revisions, { characterId: null, partyIds: [] }),
      );
      const labels = createRulesLabels(dictionary, lang, content);
      return content
        .list('item')
        .map((entry) => ({ ref: entry.ref, label: labels.entry('item', entry.ref) }))
        .sort((a, b) => a.label.localeCompare(b.label, lang));
    })()
      .then((options) => active && setItemOptions(options))
      .catch((err) => console.warn('[distribution] Loading items failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, identity, sources, dictionary, lang]);

  useEffect(() => {
    let active = true;
    (async () => loadCurrencyBook(campaignId, await ensureCampaignKeys(campaignId, identity), identity))()
      .then((opened) => active && setBook(opened.book))
      .catch((err) => console.warn('[distribution] Loading currencies failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, identity]);

  useEffect(() => {
    let active = true;
    fetchRoster(campaignId)
      .then((roster) => {
        if (!active) return;
        const settings = roster.settings.filter((entry) => entry.inactiveSince).map((entry) => entry.partyId);
        setInactive(new Set([...roster.inactiveCharacters, ...settings]));
      })
      .catch((err) => console.warn('[distribution] Loading the roster failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId]);

  const matches = useMemo(() => {
    const query = search.trim().toLocaleLowerCase(lang);
    if (!query) return [];
    return itemOptions.filter((option) => option.label.toLocaleLowerCase(lang).includes(query)).slice(0, MATCHES_SHOWN);
  }, [search, itemOptions, lang]);

  const recipients = selected.filter((id) => !inactive.has(id));
  const currency = currencyOf(book, currencyId) ?? book.currencies[0];
  const entered: Purse = Object.fromEntries(Object.entries(coins).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > 0));
  const split = goldMode === 'split' && Object.keys(entered).length > 0 ? splitPurse(entered, recipients.length, book) : null;
  const share: Purse = split ? split.share : entered;

  const addItem = (row: ItemRow) =>
    setItems((current) => {
      const existing = current.find((entry) => entry.key === row.key);
      if (existing) return current.map((entry) => (entry.key === row.key ? { ...entry, quantity: Math.min(INVENTORY_LIMITS.quantity, entry.quantity + 1) } : entry));
      return current.length >= INVENTORY_LIMITS.items ? current : [...current, row];
    });
  const addRef = (ref: string, label: string) => {
    addItem({ ref, quantity: 1, key: `ref:${ref}`, label });
    setSearch('');
  };
  const addFreeText = () => {
    const name = freeText.trim();
    if (!name) return;
    addItem({ name, quantity: 1, key: `name:${name.toLocaleLowerCase(lang)}`, label: name });
    setFreeText('');
  };

  const reset = () => {
    setXp(null);
    setCoins({});
    setItems([]);
    setReason('');
    setSelected([]);
  };

  const submit = async () => {
    setError(null);
    if (recipients.length === 0) return setError(t.chooseRecipients);
    const sign = direction === 'give' ? 1 : -1;
    const xpAmount = isXp && xp ? xp * sign : 0;
    const hasCoins = Object.keys(share).length > 0;
    const itemChanges: ItemChange[] = items.map((row) => ('ref' in row ? { ref: row.ref, quantity: row.quantity * sign } : { name: row.name, quantity: row.quantity * sign }));
    if (xpAmount === 0 && !hasCoins && itemChanges.length === 0) return setError(t.nothing);

    setBusy(true);
    try {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const text = reason.trim();
      if (hasCoins || itemChanges.length > 0) {
        const response = await fetchInventory(campaignId, recipients);
        // Taking: each character pays from what it holds, with change (smallest coins first)
        const coinsOf = new Map<string, Purse>();
        if (hasCoins && direction === 'take') {
          const { entries } = await openInventory(campaignId, response, { kind: 'dm', keys });
          const short: string[] = [];
          for (const id of recipients) {
            const base = startingEquipment.get(id) ?? { items: [], coins: 0 };
            const held = applyInventoryChanges(base, countingChanges(entries, id, book), book).coins;
            const taken = takeFromPurse(held, share, book);
            if (taken) coinsOf.set(id, taken);
            else short.push(characters.find((character) => character.id === id)?.name ?? id);
          }
          if (short.length > 0) {
            setError(formatMessage(t.notEnough, { characters: short.join(', ') }));
            return;
          }
        }
        const drafts: ChangeDraft[] = recipients.map((characterId) => ({
          id: uuidV7(),
          characterId,
          coins: !hasCoins ? {} : direction === 'give' ? share : (coinsOf.get(characterId) ?? {}),
          items: itemChanges,
          reason: text,
        }));
        await recordInventoryChanges(campaignId, keys, identity, response.owners, drafts, recipients.length > 1 ? uuidV7() : null);
      }
      if (xpAmount !== 0) {
        const levels = new Map(characters.map((character) => [character.id, character.level ?? 1]));
        const startXp = (id: string) => xpForLevel(levels.get(id) ?? 1);
        const ledger = await loadLedger(campaignId, keys, identity);
        const entry = { id: uuidV7(), at: new Date().toISOString(), by: identity.userId, kind: 'xp' as const, characters: recipients, amount: xpAmount, reason: text };
        await updateLedger(campaignId, keys, identity, ledger, (current) => addLedgerEntry(current, entry, startXp));
        if (xpAmount > 0) void notifyAdvancement(campaignId, 'xp_awarded', recipients);
      }
      showToast(formatMessage(direction === 'give' ? t.done : t.doneTake, { count: recipients.length }));
      reset();
    } catch (err) {
      console.error('[distribution] Saving failed:', err);
      setError(err instanceof InventoryError && err.message === 'owner-keys-missing' ? t.ownerKeysMissing : t.failed);
    } finally {
      setBusy(false);
    }
  };

  const pickable = characters.map((character) => ({ id: character.id, name: character.name, detail: character.ownerName }));

  return (
    <div className="space-y-5 rounded-xl border border-line-subtle bg-surface-sunken/40 p-4">
      <p className="text-xs text-fg-muted max-w-3xl">{t.intro}</p>
      <RecipientPicker
        characters={pickable}
        parties={parties}
        inactive={inactive}
        selected={selected}
        onChange={setSelected}
        labels={{ legend: t.recipients, all: t.all, none: t.none, party: t.party, empty: t.noCharacters }}
      />

      <div className="space-y-2">
        <p className="text-sm font-semibold text-fg">{t.direction}</p>
        <SegmentedControl
          label={t.direction}
          value={direction}
          onChange={setDirection}
          options={[
            { value: 'give', label: t.give },
            { value: 'take', label: t.take },
          ]}
        />
      </div>

      {isXp && <NumberField label={t.xp} value={xp} onChange={setXp} min={0} max={ADVANCEMENT_LIMITS.xp} optional hint={t.xpHint} className="w-48" />}

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-fg">{t.coins}</legend>
        <div className="flex flex-wrap items-end gap-4">
          {book.currencies.length > 1 && (
            <SelectField
              label={t.currency}
              value={currency.id}
              onChange={(next) => {
                setCurrencyId(next);
                setCoins({});
              }}
              options={book.currencies.map((entry) => ({ value: entry.id, label: currencyName(entry, c) }))}
              className="w-60"
            />
          )}
          <div className="space-y-2">
            <p className="text-sm font-medium text-fg">{t.goldMode}</p>
            <SegmentedControl
              label={t.goldMode}
              value={goldMode}
              onChange={setGoldMode}
              options={[
                { value: 'each', label: t.goldEach },
                { value: 'split', label: t.goldSplit },
              ]}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-3">
          {[...activeCoins(currency)]
            .sort((a, b) => b.value - a.value)
            .map((coin) => {
              const key = coinKey(currency.id, coin.id);
              return (
                <div key={key} className="flex items-end gap-2">
                  <span className="mb-3 text-xl">
                    <CoinIcon icon={coin.icon} />
                  </span>
                  <NumberField
                    label={coinAbbr(currency, coin, c)}
                    value={coins[key] ?? null}
                    onChange={(value) => setCoins((current) => ({ ...current, [key]: value }))}
                    min={0}
                    max={CURRENCY_LIMITS.count}
                    optional
                    hint={coinName(currency, coin, c)}
                    className="w-32"
                  />
                </div>
              );
            })}
        </div>
        {direction === 'take' && <p className="text-2xs text-fg-muted">{t.takeHint}</p>}
        {split && recipients.length > 0 && (
          <p className="text-2xs text-fg-muted">
            {Object.keys(split.remainder).length === 0
              ? formatMessage(t.splitPreview, { share: formatPurse(split.share, book, c, lang) || '0' })
              : formatMessage(t.splitRemainder, {
                  share: formatPurse(split.share, book, c, lang) || '0',
                  remainder: Object.entries(split.remainder)
                    .map(([id, value]) => {
                      const entry = currencyOf(book, id);
                      return entry ? formatPurse(largestOf(value, entry), book, c, lang) : '';
                    })
                    .join(', '),
                })}
          </p>
        )}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-fg">{t.items}</legend>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <SearchField label={t.itemSearch} value={search} onChange={setSearch} placeholder={t.itemSearchPlaceholder} clearLabel={t.itemSearchClear} />
            {search.trim() && (
              <ul className="divide-y divide-line-subtle rounded-lg border border-line-subtle bg-surface">
                {matches.length === 0 ? (
                  <li className="px-3 py-2 text-xs text-fg-muted">{t.itemNoMatch}</li>
                ) : (
                  matches.map((option) => (
                    <li key={option.ref}>
                      <button type="button" className="realm-dashboard-row w-full px-3 py-2 text-left text-sm text-fg" onClick={() => addRef(option.ref, option.label)}>
                        <Icon name="plus" className="text-accent" />
                        <span>{option.label}</span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
          <div className="space-y-2">
            <div className="flex items-end gap-2">
              <TextField label={t.freeText} value={freeText} onChange={setFreeText} maxLength={INVENTORY_LIMITS.name} hint={t.freeTextHint} className="flex-1" />
              <Button size="sm" variant="secondary" icon="plus" disabled={!freeText.trim()} onClick={addFreeText} className="mb-7">
                {t.freeTextAdd}
              </Button>
            </div>
          </div>
        </div>
        {items.length === 0 ? (
          <p className="text-xs text-fg-muted">{t.noItems}</p>
        ) : (
          <ul className="divide-y divide-line-subtle rounded-lg border border-line-subtle bg-surface">
            {items.map((row) => (
              <li key={row.key} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
                <span className="flex items-center gap-2 text-sm text-fg">
                  <Icon name={'ref' in row ? 'package' : 'pencil'} className="text-fg-muted" />
                  {row.label}
                  {'name' in row && <span className="text-2xs text-fg-muted">· {t.freeTextTag}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <NumberStepper
                    value={row.quantity}
                    min={1}
                    max={INVENTORY_LIMITS.quantity}
                    onChange={(quantity) => setItems((current) => current.map((entry) => (entry.key === row.key ? { ...entry, quantity } : entry)))}
                    label={formatMessage(t.quantity, { item: row.label })}
                    decreaseLabel={`${row.label} -1`}
                    increaseLabel={`${row.label} +1`}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="trash"
                    aria-label={formatMessage(t.remove, { item: row.label })}
                    onClick={() => setItems((current) => current.filter((entry) => entry.key !== row.key))}
                  />
                </span>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      <TextField label={t.reason} value={reason} onChange={setReason} placeholder={t.reasonPlaceholder} maxLength={INVENTORY_LIMITS.reason} />
      {error && <Alert tone="warning">{error}</Alert>}
      <Button variant="primary" icon={direction === 'give' ? 'package' : 'minus'} busy={busy} disabled={busy} onClick={() => void submit()}>
        {direction === 'give' ? t.submitGive : t.submitTake}
      </Button>
    </div>
  );
}
