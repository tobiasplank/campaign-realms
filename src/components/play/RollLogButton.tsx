/**
 * Hexagonal button at the bottom left that opens the latest rolls of the
 * signed-in user, plus a dice tray for free rolls: clicked dice stack into
 * an editable formula that is rolled with "Roll". The list lives on
 * this device only (src/lib/play/rollLog.ts), so it works with and without
 * a campaign. On the fight page (S3) free rolls also go to `onRoll`, which
 * sends them to the fight; DM roles may roll hidden. On campaign pages it
 * sits beside the navigation (`.realm-workspace` rules in global.css).
 */
import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import FloatingActionButton from '../base/FloatingActionButton';
import Icon from '../base/Icon';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/characters';
import type { TranslationDictionary } from '../../i18n/en';
import { DIE_SIZES, localDice, type DieSize } from '../../lib/play/dice';
import { addTrayDie, trayCounts } from '../../lib/play/diceTray';
import { clearRollLog, restoreRollLog, type RollEntry } from '../../lib/play/rollLog';
import { useRollLog } from './useRollLog';
import { formatMessage } from '../../lib/ui/format';
import { showUndoToast } from '../../lib/ui/toast';
import { rollDetail, useRoller } from './useRoller';
import '../../styles/play.css';
import '../../styles/campaign.css';

interface RollLogButtonProps {
  userId: string;
  lang: Locale;
  /** Passed by islands that already hold it; Astro pages pass only `lang` */
  dictionary?: TranslationDictionary;
  /** The fight page: free rolls also go to the fight (S3) */
  onRoll?: (entry: RollEntry, hidden: boolean) => void;
  /** DM roles in the fight: offer a hidden roll */
  hiddenRolls?: boolean;
}

export default function RollLogButton({ userId, lang, dictionary: given, onRoll, hiddenRolls = false }: RollLogButtonProps) {
  const dictionary = given ?? getTranslations(lang);
  const t = dictionary.characters.rolls;
  const entries = useRollLog(userId);
  const roller = useRoller(userId, '', dictionary);
  const [open, setOpen] = useState(false);
  const [formula, setFormula] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [hidden, setHidden] = useState(false);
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

  // The text is the source; the counts on the dice follow it
  const counts = trayCounts(formula);
  const addDie = (sides: DieSize) => {
    setFormula((current) => addTrayDie(current, sides, t.dieSymbol));
    setInvalid(false);
  };

  /** Rolls only here; the tray keeps the formula for another roll */
  const rollFree = (event: SubmitEvent) => {
    event.preventDefault();
    const text = formula.trim();
    const entry = roller.formula('dice', formatMessage(t.freeRoll, { dice: localDice(text.toLowerCase().replaceAll('w', 'd'), t) }), text);
    setInvalid(entry === null);
    if (entry && onRoll) onRoll(entry, hiddenRolls && hidden);
  };

  return (
    <div className="realm-roll-log-anchor fixed left-5 z-40 flex flex-col items-start gap-3 print:hidden">
      {open && (
        <section
          id={panelId}
          aria-label={t.heading}
          className="w-[min(24rem,calc(100vw-2.5rem))] max-h-[min(36rem,calc(100dvh-8rem))] flex flex-col rounded-xl border border-line bg-surface realm-popover"
        >
          <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-line-subtle">
            <h2 className="font-serif font-bold text-heading">{t.heading}</h2>
            <div className="flex items-center gap-1">
              {entries.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon="trash"
                  onClick={() => {
                    const cleared = clearRollLog(userId);
                    showUndoToast(t.cleared, () => restoreRollLog(userId, cleared));
                  }}
                >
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
            {/* Clicking stacks dice into the formula below; nothing is rolled yet */}
            <div className="flex flex-wrap gap-1.5">
              {DIE_SIZES.map((sides) => {
                const count = counts[sides] ?? 0;
                return (
                  <button
                    key={sides}
                    type="button"
                    className={`realm-btn realm-btn--${count > 0 ? 'primary' : 'secondary'} realm-btn--sm font-mono relative`}
                    aria-label={count > 0 ? formatMessage(t.dieCount, { die: localDice(`d${sides}`, t), count }) : formatMessage(t.addDie, { die: localDice(`d${sides}`, t) })}
                    onClick={() => addDie(sides)}
                  >
                    {localDice(`d${sides}`, t)}
                    {count > 0 && (
                      <span className="realm-die-count" aria-hidden="true">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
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
                className="realm-input min-w-0 flex-1 font-mono"
              />
              {formula && (
                <button type="button" className="realm-btn realm-btn--ghost realm-btn--sm" aria-label={t.clearTray} title={t.clearTray} onClick={() => setFormula('')}>
                  <Icon name="close" />
                </button>
              )}
              <Button type="submit" variant="primary" size="sm" icon="dices" disabled={!formula.trim()}>
                {t.rollFormula}
              </Button>
            </form>
            {invalid && <p className="text-2xs text-danger">{t.invalidFormula}</p>}
            {onRoll && hiddenRolls && <Checkbox checked={hidden} onChange={setHidden} label={t.hiddenRoll} />}
            <p className="text-2xs text-fg-faint">{onRoll ? t.inFight : t.deviceOnly}</p>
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
