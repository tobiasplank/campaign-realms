/**
 * Currencies of a campaign in its settings (phase P2c): DM roles rename the
 * SRD coins, change their values, add own coins and currencies with icons
 * or own images, and set exchange rates. Saved as encrypted campaign
 * content; coins are archived rather than deleted.
 */
import { useEffect, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Toggle from '../../base/Toggle';
import NumberField from '../../base/NumberField';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/items';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import {
  COIN_ICONS,
  COIN_TONES,
  CURRENCY_LIMITS,
  STANDARD_COINS,
  STANDARD_CURRENCY,
  STANDARD_VALUES,
  activeCoins,
  STANDARD_NO_CHANGE,
  defaultCurrencyBook,
  parseCurrencyBook,
  type Coin,
  type CoinTone,
  type Currency,
  type CurrencyBook,
  type StandardCoin,
} from '../../../lib/campaign/currency';
import { loadCurrencyBook, saveCurrencyBook, type OpenCurrencyBook } from '../../../lib/campaign/currencyStore';
import { uploadCoinImage } from '../../../lib/campaign/coinUpload';
import { ContentRequestError } from '../../../lib/campaignContent/client';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import CoinIcon from './CoinIcon';
import { coinAbbr, coinName, smallestCoin } from './labels';

interface CurrencyEditorProps {
  campaignId: string;
  userId: string;
  lang: Locale;
}

type Labels = TranslationDictionary['currencies'];

const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
const isStandard = (currency: Currency, coin: Coin) => currency.id === STANDARD_CURRENCY && (STANDARD_COINS as readonly string[]).includes(coin.id);

/** Empty texts become null; own coins and currencies need a name and an abbreviation */
function normalize(book: CurrencyBook): CurrencyBook | null {
  const currencies: Currency[] = [];
  for (const currency of book.currencies) {
    const name = currency.name?.trim() || null;
    if (!name && currency.id !== STANDARD_CURRENCY) return null;
    const coins: Coin[] = [];
    for (const coin of currency.coins) {
      const coinName = coin.name?.trim() || null;
      const abbr = coin.abbr?.trim() || null;
      if ((!coinName || !abbr) && !isStandard(currency, coin)) return null;
      coins.push({ ...coin, name: coinName, abbr });
    }
    coins.sort((a, b) => Number(Boolean(a.archived)) - Number(Boolean(b.archived)) || b.value - a.value);
    currencies.push({ ...currency, name, coins });
  }
  return parseCurrencyBook({ ...book, currencies });
}

export default function CurrencyEditor({ campaignId, userId, lang }: CurrencyEditorProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.currencies;
  return (
    <section className="space-y-4" aria-labelledby="settings-currencies">
      <div className="space-y-1">
        <h2 id="settings-currencies" className="font-serif text-xl font-bold text-heading">
          {t.heading}
        </h2>
        <p className="max-w-3xl text-sm text-fg-secondary">{t.intro}</p>
      </div>
      <IdentityGate userId={userId} labels={dictionary.identity} compact>
        {(identity) => <Editor campaignId={campaignId} identity={identity} t={t} lang={lang} />}
      </IdentityGate>
    </section>
  );
}

function Editor({ campaignId, identity, t, lang }: { campaignId: string; identity: Identity; t: Labels; lang: Locale }) {
  const [opened, setOpened] = useState<OpenCurrencyBook | null>(null);
  const [draft, setDraft] = useState<CurrencyBook>(defaultCurrencyBook);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => loadCurrencyBook(campaignId, await ensureCampaignKeys(campaignId, identity), identity))()
      .then((loaded) => {
        if (!active) return;
        setOpened(loaded);
        setDraft(structuredClone(loaded.book));
        setFailed(false);
      })
      .catch((err) => {
        console.error('[currencies] Loading failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, run]);

  if (failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!opened) return <p className="text-sm text-fg-muted">{t.loading}</p>;

  const savedIds = new Set(opened.book.currencies.map((currency) => currency.id));
  const changed = JSON.stringify(draft) !== JSON.stringify(opened.book);
  const setCurrency = (id: string, next: Currency) => setDraft((book) => ({ ...book, currencies: book.currencies.map((entry) => (entry.id === id ? next : entry)) }));

  const save = async () => {
    setError(null);
    const book = normalize(draft);
    if (!book) return setError(t.invalid);
    setBusy(true);
    try {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const next = await saveCurrencyBook(campaignId, keys, identity, opened, book);
      setOpened(next);
      setDraft(structuredClone(next.book));
      showToast(t.saved);
    } catch (err) {
      console.error('[currencies] Saving failed:', err);
      setError(err instanceof ContentRequestError && err.status === 409 ? t.conflict : t.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  const addCurrency = () =>
    setDraft((book) => ({
      ...book,
      currencies: [
        ...book.currencies,
        {
          id: newId('cur'),
          name: '',
          rate: { copper: 100, units: 1 },
          coins: [{ id: newId('coin'), name: '', abbr: '', value: 1, icon: { kind: 'set', name: 'coins', tone: 'neutral' } }],
        },
      ],
    }));

  return (
    <div className="space-y-4">
      {opened.unreadable && <Alert tone="warning">{t.unreadable}</Alert>}
      {draft.currencies.map((currency) => (
        <CurrencyCard
          key={currency.id}
          campaignId={campaignId}
          lang={lang}
          currency={currency}
          onChange={(next) => setCurrency(currency.id, next)}
          onRemove={savedIds.has(currency.id) ? null : () => setDraft((book) => ({ ...book, currencies: book.currencies.filter((entry) => entry.id !== currency.id) }))}
          t={t}
        />
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" icon="plus" disabled={draft.currencies.length >= CURRENCY_LIMITS.currencies} onClick={addCurrency}>
          {t.addCurrency}
        </Button>
      </div>
      {error && <Alert tone="warning">{error}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" icon="save" busy={busy} disabled={busy || !changed} onClick={() => void save()}>
          {t.save}
        </Button>
        {changed && (
          <Button variant="ghost" icon="rotate-ccw" disabled={busy} onClick={() => setRun((count) => count + 1)}>
            {t.discard}
          </Button>
        )}
      </div>
    </div>
  );
}

function CurrencyCard({
  campaignId,
  currency,
  onChange,
  onRemove,
  t,
  lang,
}: {
  campaignId: string;
  lang: Locale;
  currency: Currency;
  onChange: (next: Currency) => void;
  onRemove: (() => void) | null;
  t: Labels;
}) {
  const standard = currency.id === STANDARD_CURRENCY;
  const unit = smallestCoin(currency);
  const unitAbbr = unit ? coinAbbr(currency, unit, t) : '';
  const copperAbbr = t.coins.cp.abbr;
  // Rows keep their place while the DM types; saving sorts them by value
  const coins = currency.coins;
  const setCoin = (id: string, patch: Partial<Coin>) => onChange({ ...currency, coins: currency.coins.map((coin) => (coin.id === id ? { ...coin, ...patch } : coin)) });

  const resetStandard = () =>
    onChange({
      ...currency,
      coins: currency.coins.map((coin) => ((STANDARD_COINS as readonly string[]).includes(coin.id) ? { ...coin, value: STANDARD_VALUES[coin.id as StandardCoin], archived: undefined, noChange: STANDARD_NO_CHANGE.includes(coin.id as StandardCoin) ? true : undefined } : coin)),
    });
  const addCoin = () => {
    const highest = Math.max(1, ...currency.coins.map((coin) => coin.value));
    onChange({
      ...currency,
      coins: [...currency.coins, { id: newId('coin'), name: '', abbr: '', value: Math.min(CURRENCY_LIMITS.value, highest * 10), icon: { kind: 'set', name: 'coins', tone: 'neutral' } }],
    });
  };

  return (
    <div className="space-y-4 rounded-xl border border-line-subtle realm-surface p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <TextField
          label={t.currencyName}
          value={currency.name ?? ''}
          onChange={(name) => onChange({ ...currency, name })}
          placeholder={standard ? t.standardName : undefined}
          maxLength={CURRENCY_LIMITS.name}
          hint={standard ? t.standardHint : undefined}
          className="min-w-[16rem] flex-1"
        />
        {standard ? (
          <Button variant="ghost" size="sm" icon="rotate-ccw" onClick={resetStandard}>
            {t.resetStandard}
          </Button>
        ) : (
          onRemove && (
            <Button variant="ghost" size="sm" icon="trash" onClick={onRemove}>
              {t.removeCurrency}
            </Button>
          )
        )}
      </div>

      {!standard && unit && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-fg">{t.rate}</p>
          <div className="flex flex-wrap items-start gap-3">
            <NumberField
              label={formatMessage(t.rateUnits, { unit: unitAbbr })}
              value={currency.rate.units}
              onChange={(units) => onChange({ ...currency, rate: { ...currency.rate, units: units ?? 1 } })}
              min={1}
              max={CURRENCY_LIMITS.rate}
              className="w-44"
            />
            <NumberField
              label={formatMessage(t.rateCopper, { copperAbbr })}
              value={currency.rate.copper}
              onChange={(copper) => onChange({ ...currency, rate: { ...currency.rate, copper: copper ?? 1 } })}
              min={1}
              max={CURRENCY_LIMITS.rate}
              className="w-44"
            />
          </div>
          <p className="text-2xs text-fg-muted">{formatMessage(t.rateHint, { units: currency.rate.units, unit: unitAbbr, copper: currency.rate.copper, copperAbbr })}</p>
        </div>
      )}

      <Conversion currency={currency} unitAbbr={unitAbbr} copperAbbr={copperAbbr} t={t} lang={lang} />
      <ul className="divide-y divide-line-subtle rounded-lg border border-line-subtle">
        {coins.map((coin) => (
          <CoinRow key={coin.id} campaignId={campaignId} currency={currency} coin={coin} unitAbbr={unitAbbr} onChange={(patch) => setCoin(coin.id, patch)} t={t} />
        ))}
      </ul>
      <Button variant="secondary" size="sm" icon="plus" disabled={currency.coins.length >= CURRENCY_LIMITS.coins} onClick={addCoin}>
        {t.addCoin}
      </Button>
    </div>
  );
}

/** "1 PP = 1000 CP · 1 GP = 100 CP" or, for own currencies, "1 CR = 12 LF = 300 CP" */
function Conversion({ currency, unitAbbr, copperAbbr, t, lang }: { currency: Currency; unitAbbr: string; copperAbbr: string; t: Labels; lang: Locale }) {
  const standard = currency.id === STANDARD_CURRENCY;
  const copper = (value: number) => (value * currency.rate.copper) / currency.rate.units;
  const lines = activeCoins(currency)
    .filter((coin) => coin.value > 1 || !standard)
    .sort((a, b) => b.value - a.value)
    .map((coin) => {
      const parts = [`1 ${coinAbbr(currency, coin, t)}`];
      if (coin.value > 1) parts.push(`${coin.value.toLocaleString(lang)} ${unitAbbr}`);
      if (!standard) parts.push(`${copper(coin.value).toLocaleString(lang, { maximumFractionDigits: 2 })} ${copperAbbr}`);
      return parts.join(' = ');
    });
  if (lines.length === 0) return null;
  return (
    <p className="text-2xs text-fg-muted">
      <span className="font-semibold text-fg-secondary">{t.conversion}:</span> {lines.join(' · ')}
    </p>
  );
}

function CoinRow({
  campaignId,
  currency,
  coin,
  unitAbbr,
  onChange,
  t,
}: {
  campaignId: string;
  currency: Currency;
  coin: Coin;
  unitAbbr: string;
  onChange: (patch: Partial<Coin>) => void;
  t: Labels;
}) {
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const standard = isStandard(currency, coin);
  const name = coinName(currency, coin, t);
  const defaults = standard ? t.coins[coin.id as StandardCoin] : null;
  const tone: CoinTone = coin.icon.kind === 'set' ? coin.icon.tone : 'neutral';

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setUploadError(false);
    try {
      const image = await uploadCoinImage(campaignId, file);
      onChange({ icon: { kind: 'image', ...image } });
      setPicking(false);
    } catch (err) {
      console.error('[currencies] Upload failed:', err);
      setUploadError(true);
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  return (
    <li className={`space-y-3 px-3 py-3 ${coin.archived ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-start gap-3">
        <button
          type="button"
          className="realm-btn realm-btn--ghost realm-btn--sm mt-7 text-2xl"
          aria-label={formatMessage(t.coinIcon, { coin: name })}
          aria-expanded={picking}
          onClick={() => setPicking((open) => !open)}
        >
          <CoinIcon icon={coin.icon} />
        </button>
        <TextField label={t.coinName} value={coin.name ?? ''} onChange={(value) => onChange({ name: value })} placeholder={defaults?.name} maxLength={CURRENCY_LIMITS.name} className="min-w-[12rem] flex-1" />
        <TextField label={t.coinAbbr} value={coin.abbr ?? ''} onChange={(value) => onChange({ abbr: value })} placeholder={defaults?.abbr} maxLength={CURRENCY_LIMITS.abbr} className="w-28" />
        <NumberField
          label={formatMessage(t.coinValue, { unit: unitAbbr })}
          value={coin.value}
          onChange={(value) => onChange({ value: value ?? 1 })}
          min={1}
          max={CURRENCY_LIMITS.value}
          hint={coin.value === 1 ? t.coinValueSmallest : undefined}
          className="w-40"
        />
        <Button variant="ghost" size="sm" icon={coin.archived ? 'rotate-ccw' : 'circle-pause'} className="mt-7" onClick={() => onChange({ archived: coin.archived ? undefined : true })}>
          {coin.archived ? t.restore : t.archive}
        </Button>
      </div>
      {coin.archived && <p className="text-2xs text-fg-muted">{t.archivedHint}</p>}
      {coin.value > 1 && !coin.archived && (
        <Toggle
          checked={!coin.noChange}
          onChange={(checked) => onChange({ noChange: checked ? undefined : true })}
          label={t.usedForChange}
          description={t.usedForChangeHint}
          size="sm"
        />
      )}
      {picking && (
        <div className="space-y-3 rounded-lg border border-line-subtle bg-surface-sunken/40 p-3">
          <div className="flex flex-wrap gap-1" role="group" aria-label={t.chooseIcon}>
            {COIN_ICONS.map((icon) => (
              <button
                key={icon}
                type="button"
                className={`realm-btn realm-btn--sm text-xl ${coin.icon.kind === 'set' && coin.icon.name === icon ? 'realm-btn--secondary' : 'realm-btn--ghost'}`}
                aria-pressed={coin.icon.kind === 'set' && coin.icon.name === icon}
                aria-label={t.icons[icon]}
                onClick={() => onChange({ icon: { kind: 'set', name: icon, tone } })}
              >
                <CoinIcon icon={{ kind: 'set', name: icon, tone }} />
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <SelectField
              label={t.tone}
              value={tone}
              onChange={(next) => onChange({ icon: { kind: 'set', name: coin.icon.kind === 'set' ? coin.icon.name : 'coins', tone: next } })}
              options={COIN_TONES.map((value) => ({ value, label: t.tones[value] }))}
              className="w-44"
            />
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} onChange={(event) => void upload(event.target.files?.[0])} />
            <Button variant="secondary" size="sm" icon="upload" busy={uploading} disabled={uploading} onClick={() => fileInput.current?.click()}>
              {t.uploadImage}
            </Button>
            {coin.icon.kind === 'image' && (
              <Button variant="ghost" size="sm" icon="coins" onClick={() => onChange({ icon: { kind: 'set', name: 'coins', tone: 'neutral' } })}>
                {t.removeImage}
              </Button>
            )}
          </div>
          <p className="text-2xs text-fg-muted">{t.uploadHint}</p>
          {uploadError && <Alert tone="warning">{t.uploadFailed}</Alert>}
        </div>
      )}
    </li>
  );
}
