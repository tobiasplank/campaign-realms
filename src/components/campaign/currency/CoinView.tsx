/**
 * A coin in the campaign settings (phase P2c): its picture or symbol, name,
 * abbreviation and value, and whether it is used for change. Coins are
 * archived rather than deleted.
 */
import { useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import NumberField from '../../base/NumberField';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import type { TranslationDictionary } from '../../../i18n/en';
import { COIN_ICONS, COIN_TONES, CURRENCY_LIMITS, STANDARD_COINS, STANDARD_CURRENCY, type Coin, type CoinTone, type Currency } from '../../../lib/campaign/currency';
import { uploadCoinImage } from '../../../lib/campaign/coinUpload';
import { chooseByArrow } from '../../../lib/ui/choice-group';
import { formatMessage } from '../../../lib/ui/format';
import CoinIcon from './CoinIcon';
import { coinAbbr, smallestCoin } from './labels';
import '../../../styles/campaign-setup.css';
import '../../../styles/play.css';

/** So many symbols stand there at first */
const FIRST_ICONS = 6;

interface CoinViewProps {
  campaignId: string;
  currency: Currency;
  coin: Coin;
  onChange: (patch: Partial<Coin>) => void;
  t: TranslationDictionary['currencies'];
}

export default function CoinView({ campaignId, currency, coin, onChange, t }: CoinViewProps) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const icon = coin.icon.kind === 'set' ? coin.icon : null;
  const [all, setAll] = useState(icon !== null && COIN_ICONS.indexOf(icon.name) >= FIRST_ICONS);
  const tone: CoinTone = icon?.tone ?? 'neutral';
  const standard = currency.id === STANDARD_CURRENCY ? STANDARD_COINS.find((id) => id === coin.id) : undefined;
  const defaults = standard ? t.coins[standard] : null;
  const unit = smallestCoin(currency);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setUploadError(false);
    try {
      onChange({ icon: { kind: 'image', ...(await uploadCoinImage(campaignId, file)) } });
    } catch (err) {
      console.error('[currencies] Upload failed:', err);
      setUploadError(true);
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4">
        <CoinIcon icon={coin.icon} className="realm-setup-coin" />
        <div className="min-w-0">
          <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-label={t.uploadImage} onChange={(event) => void upload(event.target.files?.[0])} />
          <Button variant="ghost" size="sm" icon="image" busy={uploading} onClick={() => fileInput.current?.click()}>
            {t.uploadImage}
          </Button>
          <p className="realm-setup-hint">{t.uploadHint}</p>
          {!icon && (
            <Button variant="ghost" size="sm" onClick={() => onChange({ icon: { kind: 'set', name: 'coins', tone: 'neutral' } })}>
              {t.removeImage}
            </Button>
          )}
        </div>
      </div>
      {uploadError && <Alert tone="danger">{t.uploadFailed}</Alert>}

      <div className="space-y-1">
        <p className="realm-field-label">{t.chooseIcon}</p>
        <div className="realm-setup-symbols" role="radiogroup" aria-label={t.chooseIcon}>
          {COIN_ICONS.slice(0, all ? undefined : FIRST_ICONS).map((name, index) => {
            const chosen = icon?.name === name;
            return (
              <button key={name} type="button" role="radio" aria-checked={chosen} aria-label={t.icons[name]} tabIndex={chosen || (!icon && index === 0) ? 0 : -1} className={`realm-setup-symbol${chosen ? ' realm-chosen' : ''}`} onKeyDown={chooseByArrow} onClick={() => onChange({ icon: { kind: 'set', name, tone } })}>
                <CoinIcon icon={{ kind: 'set', name, tone }} />
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-fg-secondary">{icon && formatMessage(t.chosenIcon, { icon: t.icons[icon.name] })}</span>
          {!all && (
            <button type="button" className="realm-details-link" onClick={() => setAll(true)}>
              {formatMessage(t.allIcons, { count: COIN_ICONS.length })}
            </button>
          )}
        </div>
      </div>
      {icon && (
        <div className="space-y-1">
          <p className="realm-field-label">{formatMessage(t.tone, { tone: t.tones[tone] })}</p>
          <div className="realm-setup-symbols" role="radiogroup" aria-label={formatMessage(t.tone, { tone: t.tones[tone] })}>
            {COIN_TONES.map((value) => (
              <button key={value} type="button" role="radio" aria-checked={value === tone} aria-label={t.tones[value]} tabIndex={value === tone ? 0 : -1} className={`realm-setup-symbol${value === tone ? ' realm-chosen' : ''}`} onKeyDown={chooseByArrow} onClick={() => onChange({ icon: { ...icon, tone: value } })}>
                <span className={`realm-setup-swatch realm-coin--${value}`} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="realm-setup-pair" data-second="short">
        <TextField label={t.coinName} value={coin.name ?? ''} onChange={(name) => onChange({ name })} placeholder={defaults?.name} maxLength={CURRENCY_LIMITS.name} />
        <TextField label={t.coinAbbr} value={coin.abbr ?? ''} onChange={(abbr) => onChange({ abbr })} placeholder={defaults?.abbr} maxLength={CURRENCY_LIMITS.abbr} />
      </div>
      <NumberField label={formatMessage(t.coinValue, { unit: unit ? coinAbbr(currency, unit, t) : '' })} value={coin.value} onChange={(value) => onChange({ value: value ?? 1 })} min={1} max={CURRENCY_LIMITS.value} hint={coin.value === 1 ? t.coinValueSmallest : undefined} />
      {coin.value > 1 && !coin.archived && (
        <div className="realm-surface realm-setup-rows">
          <Toggle checked={!coin.noChange} onChange={(checked) => onChange({ noChange: checked ? undefined : true })} label={t.usedForChange} description={t.usedForChangeHint} />
        </div>
      )}
      <div>
        <Button variant="ghost" size="sm" icon={coin.archived ? 'rotate-ccw' : 'circle-pause'} onClick={() => onChange({ archived: coin.archived ? undefined : true })}>
          {coin.archived ? t.restore : t.archive}
        </Button>
        <p className="realm-setup-note">{t.archivedHint}</p>
      </div>
    </div>
  );
}
