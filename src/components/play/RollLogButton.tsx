/**
 * Hexagonal button at the bottom right that opens the latest rolls of the
 * signed-in user, plus a small dice tray for free rolls. The list lives on
 * this device only (src/lib/play/rollLog.ts), so it works with and without
 * a campaign.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import Button from '../base/Button';
import FloatingActionButton from '../base/FloatingActionButton';
import Icon from '../base/Icon';
import { getTranslations, type Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import { DIE_SIZES } from '../../lib/play/dice';
import { clearRollLog, useRollLog } from '../../lib/play/rollLog';
import { formatMessage } from '../../lib/ui/format';
import { localDice, rollDetail, useRoller } from './useRoller';

interface RollLogButtonProps {
  userId: string;
  lang: Locale;
  /** Passed by islands that already hold it; Astro pages pass only `lang` */
  dictionary?: TranslationDictionary;
}

export default function RollLogButton({ userId, lang, dictionary: given }: RollLogButtonProps) {
  const dictionary = given ?? getTranslations(lang);
  const t = dictionary.characters.rolls;
  const entries = useRollLog(userId);
  const roller = useRoller(userId, '', dictionary);
  const [open, setOpen] = useState(false);
  const [formula, setFormula] = useState('');
  const [invalid, setInvalid] = useState(false);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const time = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const rollFree = (event: FormEvent) => {
    event.preventDefault();
    const entry = roller.formula('dice', localDice(formula.trim().toLowerCase().replaceAll('w', 'd'), t), formula);
    setInvalid(entry === null);
    if (entry) setFormula('');
  };

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-3 print:hidden">
      {open && (
        <section
          id={panelId}
          aria-label={t.heading}
          className="w-[min(24rem,calc(100vw-2.5rem))] max-h-[min(36rem,calc(100vh-8rem))] flex flex-col rounded-xl border border-line bg-surface realm-popover"
        >
          <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-line-subtle">
            <h2 className="font-serif font-bold text-heading">{t.heading}</h2>
            <div className="flex items-center gap-1">
              {entries.length > 0 && (
                <Button variant="ghost" size="sm" icon="trash" onClick={() => clearRollLog(userId)}>
                  {t.clear}
                </Button>
              )}
              <button type="button" className="realm-btn realm-btn--ghost realm-btn--sm" aria-label={t.close} onClick={() => setOpen(false)}>
                <Icon name="close" />
              </button>
            </div>
          </header>

          <ol className="flex-1 overflow-y-auto px-4 py-2 divide-y divide-line-subtle" aria-live="polite">
            {entries.length === 0 && <li className="py-6 text-xs text-fg-muted text-center">{t.empty}</li>}
            {entries.map((entry) => (
              <li key={entry.id} className="py-2 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-fg truncate">
                    {entry.label}
                    {entry.source && <span className="text-fg-faint"> · {entry.source}</span>}
                  </p>
                  <p className="text-2xs text-fg-muted">
                    {localDice(entry.formula, t)} · {rollDetail(entry, t)} · {time.format(entry.at)}
                  </p>
                  {entry.natural && <p className={`text-2xs ${entry.natural === 'critical' ? 'text-gold' : 'text-danger'}`}>{entry.natural === 'critical' ? t.critical : t.fumble}</p>}
                </div>
                <span className={`font-mono text-lg font-bold ${entry.natural === 'critical' ? 'text-gold' : entry.natural === 'fumble' ? 'text-danger' : 'text-heading'}`}>{entry.total}</span>
              </li>
            ))}
          </ol>

          <footer className="px-4 py-3 border-t border-line-subtle space-y-2">
            <h3 className="text-2xs font-semibold text-fg-muted">{t.quickDice}</h3>
            <div className="flex flex-wrap gap-1.5">
              {DIE_SIZES.map((sides) => (
                <button
                  key={sides}
                  type="button"
                  className="realm-btn realm-btn--secondary realm-btn--sm font-mono"
                  onClick={() => roller.formula('dice', `${t.freeRoll} ${localDice(`1d${sides}`, t)}`, `1d${sides}`)}
                >
                  {localDice(`d${sides}`, t)}
                </button>
              ))}
            </div>
            <form className="flex gap-2" onSubmit={rollFree}>
              <input
                type="text"
                value={formula}
                onChange={(event) => {
                  setFormula(event.target.value);
                  setInvalid(false);
                }}
                maxLength={40}
                aria-label={t.formula}
                aria-invalid={invalid || undefined}
                placeholder={t.formula}
                className="realm-input min-w-0 flex-1"
              />
              <Button type="submit" variant="primary" size="sm" icon="dices" disabled={!formula.trim()}>
                {t.rollFormula}
              </Button>
            </form>
            {invalid && <p className="text-2xs text-danger">{t.invalidFormula}</p>}
            <p className="text-2xs text-fg-faint">{t.deviceOnly}</p>
          </footer>
        </section>
      )}
      <FloatingActionButton
        ref={buttonRef}
        shape="hexagon"
        icon={open ? 'close' : 'dices'}
        label={open ? t.close : formatMessage(t.open, {})}
        title={t.open}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
      />
    </div>
  );
}
