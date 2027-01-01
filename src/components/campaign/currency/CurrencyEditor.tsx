/**
 * Currencies of a campaign in its settings (phase P2c): DM roles rename the
 * SRD coins, change their values, add own coins and currencies with icons
 * or own images, and set exchange rates. Saved as encrypted campaign
 * content; coins are archived rather than deleted.
 */
import { useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/campaignWizard';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/items';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import {
  CURRENCY_LIMITS,
  STANDARD_COINS,
  STANDARD_CURRENCY,
  STANDARD_NO_CHANGE,
  STANDARD_VALUES,
  defaultCurrencyBook,
  parseCurrencyBook,
  type Coin,
  type Currency,
  type CurrencyBook,
} from '../../../lib/campaign/currency';
import { loadCurrencyBook, saveCurrencyBook, type OpenCurrencyBook } from '../../../lib/campaign/currencyStore';
import { ContentRequestError } from '../../../lib/campaignContent/client';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import OpenRow from '../settings/OpenRow';
import { SettingsActions, SettingsProblem, SubView, useSettingsFrame, useSettingsUnit, type SettingsError } from '../settings/frame';
import Folds from '../wizard/Folds';
import CoinIcon from './CoinIcon';
import CoinView from './CoinView';
import CurrencyView, { Conversion } from './CurrencyView';
import { coinAbbr, coinName, currencyName, smallestCoin } from './labels';
import FormerNote from '../former/FormerNote';
import '../../../styles/campaign-setup.css';

interface CurrencyEditorProps {
  campaignId: string;
  userId: string;
  lang: Locale;
}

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

/** What is open: a coin, or name and rate of a currency; `before` is the book Cancel puts back */
interface Opened {
  currencyId: string;
  coinId: string | null;
  before: CurrencyBook;
}

export default function CurrencyEditor({ campaignId, userId, lang }: CurrencyEditorProps) {
  const dictionary = getTranslations(lang);
  return (
    <IdentityGate userId={userId} labels={dictionary.identity} compact>
      {(identity) => <Editor campaignId={campaignId} identity={identity} dictionary={dictionary} lang={lang} />}
    </IdentityGate>
  );
}

function Editor({ campaignId, identity, dictionary, lang }: { campaignId: string; identity: Identity; dictionary: TranslationDictionary; lang: Locale }) {
  const t = dictionary.currencies;
  const actions = dictionary.campaignWizard.actions;
  const { wide } = useSettingsFrame();
  const [opened, setOpened] = useState<OpenCurrencyBook | null>(null);
  const [draft, setDraft] = useState<CurrencyBook>(defaultCurrencyBook);
  const [view, setView] = useState<Opened | null>(null);
  // Back from a view, its currency is open again
  const [first, setFirst] = useState<string>(STANDARD_CURRENCY);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SettingsError | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => loadCurrencyBook(campaignId, await ensureCampaignKeys(campaignId, identity), identity))()
      .then((loaded) => {
        if (!active) return;
        setOpened(loaded);
        setDraft(structuredClone(loaded.book));
        setError(null);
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

  const changed = opened !== null && JSON.stringify(draft) !== JSON.stringify(opened.book);
  const save = async (): Promise<boolean> => {
    if (!opened) return false;
    setError(null);
    const book = normalize(draft);
    if (!book) {
      setError({ text: t.invalid, reload: false });
      return false;
    }
    setBusy(true);
    try {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const next = await saveCurrencyBook(campaignId, keys, identity, opened, book);
      setOpened(next);
      setDraft(structuredClone(next.book));
      showToast(t.saved);
      return true;
    } catch (err) {
      console.error('[currencies] Saving failed:', err);
      const conflict = err instanceof ContentRequestError && err.status === 409;
      setError({ text: conflict ? t.conflict : t.saveFailed, reload: conflict });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const discard = () => {
    if (opened) setDraft(structuredClone(opened.book));
    setError(null);
  };
  useSettingsUnit({ changed, save, discard });
  const problem = <SettingsProblem error={error} title={t.failedTitle} reload={{ label: t.reload, run: () => setRun((count) => count + 1) }} />;

  if (failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!opened) return <p className="realm-setup-note">{t.loading}</p>;

  const savedIds = new Set(opened.book.currencies.map((currency) => currency.id));
  const setCurrency = (next: Currency) => setDraft((book) => ({ ...book, currencies: book.currencies.map((entry) => (entry.id === next.id ? next : entry)) }));

  const addCurrency = () => {
    const id = newId('cur');
    setView({ currencyId: id, coinId: null, before: draft });
    setDraft({
      ...draft,
      currencies: [
        ...draft.currencies,
        {
          id,
          name: '',
          rate: { copper: 100, units: 1 },
          coins: [{ id: newId('coin'), name: '', abbr: '', value: 1, icon: { kind: 'set', name: 'coins', tone: 'neutral' } }],
        },
      ],
    });
  };
  const addCoin = (currency: Currency) => {
    const id = newId('coin');
    const highest = Math.max(1, ...currency.coins.map((coin) => coin.value));
    setView({ currencyId: currency.id, coinId: id, before: draft });
    setCurrency({ ...currency, coins: [...currency.coins, { id, name: '', abbr: '', value: Math.min(CURRENCY_LIMITS.value, highest * 10), icon: { kind: 'set', name: 'coins', tone: 'neutral' } }] });
  };
  const resetStandard = (currency: Currency) =>
    setCurrency({
      ...currency,
      coins: currency.coins.map((coin) => {
        const id = STANDARD_COINS.find((standard) => standard === coin.id);
        return id ? { ...coin, value: STANDARD_VALUES[id], archived: undefined, noChange: STANDARD_NO_CHANGE.includes(id) ? true : undefined } : coin;
      }),
    });

  const shown = view && draft.currencies.find((currency) => currency.id === view.currencyId);
  const shownCoin = view && shown?.coins.find((coin) => coin.id === view.coinId);
  if (view && shown && (view.coinId === null || shownCoin)) {
    const viewProps = { back: t.back, apply: t.apply, cancel: t.cancel, onCancel: () => setDraft(view.before), onClose: () => { setFirst(view.currencyId); setView(null); } };
    if (shownCoin) {
      return (
        <SubView {...viewProps} title={coinName(shown, shownCoin, t)} detail={t.editCoin}>
          {problem}
          <CoinView campaignId={campaignId} currency={shown} coin={shownCoin} onChange={(patch) => setCurrency({ ...shown, coins: shown.coins.map((coin) => (coin.id === shownCoin.id ? { ...coin, ...patch } : coin)) })} t={t} />
        </SubView>
      );
    }
    return (
      <SubView {...viewProps} title={currencyName(shown, t)}>
        {problem}
        <CurrencyView
          currency={shown}
          onChange={setCurrency}
          onRemove={savedIds.has(shown.id) ? null : () => {
            setDraft((book) => ({ ...book, currencies: book.currencies.filter((entry) => entry.id !== shown.id) }));
            window.history.back();
          }}
          t={t}
          lang={lang}
        />
      </SubView>
    );
  }

  const coinLine = (currency: Currency, coin: Coin): string => {
    const unit = smallestCoin(currency);
    return [coin.value === 1 ? t.coinValueSmallest : formatMessage(t.coinWorth, { value: coin.value.toLocaleString(lang), unit: unit ? coinAbbr(currency, unit, t) : '' }), ...(coin.noChange ? [t.neverChange] : []), ...(coin.archived ? [t.archived] : [])].join(', ');
  };
  const folds = draft.currencies.map((currency) => {
    const standard = currency.id === STANDARD_CURRENCY;
    return {
      key: currency.id,
      title: currencyName(currency, t),
      summary: currency.coins.length === 1 ? t.countOne : formatMessage(t.count, { count: currency.coins.length }),
      content: (
        <>
          <div className="realm-surface realm-setup-rows">
            {currency.coins.map((coin) => (
              <OpenRow
                key={coin.id}
                picture={<CoinIcon icon={coin.icon} className="realm-setup-row__coin" />}
                label={<span className="realm-setup-name">{coinName(currency, coin, t)} <small>{coinAbbr(currency, coin, t)}</small></span>}
                hint={coinLine(currency, coin)}
                onClick={() => setView({ currencyId: currency.id, coinId: coin.id, before: draft })}
              />
            ))}
          </div>
          <div className="realm-setup-under">
            <Button variant="ghost" size="sm" icon="plus" disabled={currency.coins.length >= CURRENCY_LIMITS.coins} onClick={() => addCoin(currency)}>
              {t.addCoin}
            </Button>
            <Button variant="ghost" size="sm" icon="pencil" onClick={() => setView({ currencyId: currency.id, coinId: null, before: draft })}>
              {standard ? t.editStandard : t.editCurrency}
            </Button>
            {standard && (
              <Button variant="ghost" size="sm" icon="rotate-ccw" onClick={() => resetStandard(currency)}>
                {t.resetStandard}
              </Button>
            )}
          </div>
        </>
      ),
    };
  });

  return (
    <>
      <div className="realm-setup-beside">
        <div className="space-y-5">
          {opened.unreadable && !opened.handle && <Alert tone="warning">{t.unreadable}</Alert>}
          <FormerNote rows={[opened.handle]} isDm />
          {problem}
          <p className="realm-setup-note">{t.intro}</p>
          <Folds folds={folds} open={!wide} first={first} />
          <Button variant="ghost" size="sm" icon="plus" disabled={draft.currencies.length >= CURRENCY_LIMITS.currencies} onClick={addCurrency}>
            {t.addCurrency}
          </Button>
        </div>
        <aside className="realm-setup-beside__more" aria-labelledby="currencies-worth">
          <h2 id="currencies-worth" className="realm-setup-heading">{t.conversion}</h2>
          {draft.currencies.map((currency) => (
            <Conversion key={currency.id} currency={currency} t={t} lang={lang} />
          ))}
        </aside>
      </div>
      <SettingsActions label={t.save} short={dictionary.campaignWizard.settings.leaveSave} busy={busy} disabled={!changed} onSave={() => void save()} other={changed ? { label: actions.discard, onClick: discard, danger: true } : null} />
    </>
  );
}
