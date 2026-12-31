/**
 * The window of a faction in the wizard (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1): name, sign,
 * tone and whether players learn of it later. Pictures of codex
 * articles and parties are only named, never copied; an own picture is
 * uploaded like slides and goes with the encounter.
 */
import { useRef, useState, type KeyboardEvent } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import Dialog from '../base/Dialog';
import SegmentedControl from '../base/SegmentedControl';
import TextField from '../base/TextField';
import Toggle from '../base/Toggle';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import { FACTION_NAME_MAX, FACTION_SYMBOLS, FACTION_TONES, type PreparedFaction } from '../../lib/encounters/factions';
import { showToast } from '../../lib/ui/toast';
import { uploadWikiImage } from '../../lib/wiki/imageUpload';
import { WikiImageError } from '../../lib/wiki/images';
import FactionBadge from './FactionBadge';
import '../../styles/factions.css';
import '../../styles/fight.css';

interface FactionEditorProps {
  dictionary: TranslationDictionary;
  campaignId: string;
  faction: PreparedFaction;
  onFaction: (faction: PreparedFaction) => void;
  /** Absent for our own faction */
  onRemove?: () => void;
  onClose: () => void;
}

/** Arrow keys move the choice within a radio group */
function onArrows(event: KeyboardEvent<HTMLElement>): void {
  const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
  if (step === 0) return;
  event.preventDefault();
  const radios = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const next = radios[(radios.indexOf(event.target as HTMLElement) + step + radios.length) % radios.length];
  next?.focus();
  next?.click();
}

export default function FactionEditor({ dictionary, campaignId, faction, onFaction, onRemove, onClose }: FactionEditorProps) {
  const t = dictionary.encounters.factions;
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  // The upload may finish after other fields changed
  const latest = useRef({ faction, onFaction });
  latest.current = { faction, onFaction };
  const symbol = !faction.image || faction.showSymbol === true;
  const { showSymbol: _shown, ...plain } = faction;

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const { path, key, width, height } = await uploadWikiImage(campaignId, file);
      const { showSymbol: _symbol, ...current } = latest.current.faction;
      latest.current.onFaction({ ...current, image: { path, key, width, height }, own: true });
    } catch (err) {
      console.error('[encounters] Uploading a faction picture failed:', err);
      const full = err instanceof WikiImageError && err.status === 413;
      showToast(full ? t.pictureTooLarge : t.pictureFailed, full ? 'warning' : 'danger');
    } finally {
      setUploading(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <Dialog
      open
      keepsInput
      title={t.one}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          {onRemove && (
            <Button variant="danger" onClick={onRemove}>
              {t.remove}
            </Button>
          )}
          <Button variant="primary" onClick={onClose}>
            {t.done}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
      <TextField label={t.name} value={faction.name ?? ''} onChange={(name) => { const { name: _name, ...rest } = faction; onFaction(name ? { ...rest, name } : rest); }} maxLength={FACTION_NAME_MAX} placeholder={dictionary.encounters.sides[faction.side]} />

      <div className="space-y-2">
        <h3 className="realm-fight-heading">{t.sign}</h3>
        {faction.image && (
          <SegmentedControl
            label={t.sign}
            value={symbol ? 'symbol' : 'picture'}
            options={[
              { value: 'picture', label: t.picture },
              { value: 'symbol', label: t.symbol },
            ]}
            onChange={(sign) => onFaction(sign === 'symbol' ? { ...faction, showSymbol: true } : plain)}
          />
        )}
        {!symbol && (
          <div className="flex flex-wrap items-center gap-3">
            <FactionBadge faction={faction} size="lg" />
            <span className="min-w-32 flex-1 text-xs text-fg-secondary">{faction.own ? t.pictureOwn : faction.ref?.startsWith('party:') ? t.pictureFromParty : t.pictureFromWorld}</span>
          </div>
        )}
        {symbol && (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t.symbol} tabIndex={-1} onKeyDown={onArrows}>
            {FACTION_SYMBOLS.map((name) => (
              <button key={name} type="button" role="radio" className="realm-faction-symbol" aria-checked={faction.symbol === name} aria-label={t.symbols[name]} title={t.symbols[name]} onClick={() => onFaction({ ...faction, symbol: name })}>
                <Icon name={name} />
              </button>
            ))}
          </div>
        )}
        <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => void upload(event.target.files?.[0])} />
        <Button size="sm" icon="upload" busy={uploading} onClick={() => input.current?.click()}>
          {uploading ? t.uploading : faction.image ? t.otherPicture : t.choosePicture}
        </Button>
      </div>

      <div className="space-y-2">
        <h3 className="realm-fight-heading">{t.color}</h3>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t.color} tabIndex={-1} onKeyDown={onArrows}>
          {FACTION_TONES.map((tone) => (
            <button key={tone} type="button" role="radio" className="realm-faction-tone" data-faction-tone={tone} aria-checked={faction.tone === tone} aria-label={t.tones[tone]} title={t.tones[tone]} onClick={() => onFaction({ ...faction, tone })}>
              {faction.tone === tone && <Icon name="check" />}
            </button>
          ))}
        </div>
      </div>

      {onRemove && (
        <div className="realm-surface p-3">
          <Toggle
            checked={faction.hidden === true}
            onChange={(hidden) => {
              const { hidden: _hidden, ...rest } = faction;
              onFaction(hidden ? { ...rest, hidden: true } : rest);
            }}
            label={t.hide}
            description={t.hideHint}
          />
        </div>
      )}
      </div>
    </Dialog>
  );
}
