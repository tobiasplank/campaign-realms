/**
 * The result of a roll on the sheet (redesign, stage 6): the total large,
 * its dice and bonus beside it, once more and the latest rolls below. It
 * covers nothing that must be used, closes by itself and stays while someone
 * points at it, touches it or has the focus in it. Loaded later; until then,
 * and behind open windows, rolls show as toasts (lib/play/rollCard.ts).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/rollCard';
import { localDice } from '../../lib/play/dice';
import { openRollList, registerRollCard, type ShownRoll } from '../../lib/play/rollCard';
import { formatMessage } from '../../lib/ui/format';
import { PLACE_TOASTS } from '../../lib/ui/toast';
import { rollDetail } from './useRoller';
import '../../styles/play.css';

const placeToasts = () => window.dispatchEvent(new Event(PLACE_TOASTS));

/** How long a result stays untouched */
const STAY_MS = 7000;

export default function RollCard({ dictionary }: { dictionary: TranslationDictionary }) {
  const t = dictionary.rollCard;
  const labels = dictionary.characters.rolls;
  const [shown, setShown] = useState<ShownRoll | null>(null);
  const [held, setHeld] = useState(false);
  const card = useRef<HTMLElement>(null);
  const close = useCallback(() => {
    setShown(null);
    setHeld(false);
  }, []);
  useEffect(() => registerRollCard(setShown), []);
  useEffect(() => {
    if (!shown || held) return;
    const timer = window.setTimeout(close, STAY_MS);
    return () => window.clearTimeout(timer);
  }, [shown, held, close]);
  useEffect(() => {
    if (shown) placeToasts();
  }, [shown]);
  useEffect(() => {
    if (!shown) return;
    const onKey = (event: KeyboardEvent) => {
      // A window above it closes first
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog:modal')) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown, close]);

  const entry = shown?.entry;
  const natural = entry?.natural === 'critical' ? labels.critical : entry?.natural === 'fumble' ? labels.fumble : null;
  const dice = entry?.formula.replace(/\s*[+-]\s*\d+(?=$|\s)/, '');
  const spoken = entry ? [formatMessage(labels.result, { label: entry.label, total: entry.total }), rollDetail(entry, labels), natural, shown.note].filter(Boolean).join(' · ') : '';

  return (
    <>
      {/* The words of a new roll; the card itself holds buttons and is no live region */}
      <p className="sr-only" role="status">
        <span key={entry?.id}>{spoken}</span>
      </p>
      {shown && entry && (
        <section
          ref={card}
          className="realm-roll-card"
          data-keep-clear
          onAnimationEnd={placeToasts}
          aria-label={entry.label}
          onPointerEnter={() => setHeld(true)}
          onPointerDown={() => setHeld(true)}
          onPointerLeave={() => setHeld(card.current?.contains(document.activeElement) ?? false)}
          onFocus={() => setHeld(true)}
          onBlur={(event) => setHeld(event.currentTarget.contains(event.relatedTarget))}
        >
          <header className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 pt-1.5 font-serif text-xl leading-tight font-medium text-heading [overflow-wrap:anywhere]">{entry.label}</h2>
            <Button icon="close" aria-label={dictionary.ui.close} onClick={close} />
          </header>
          <div className="flex items-center gap-5">
            <p className="realm-roll-card__total realm-num" data-natural={entry.natural} key={entry.id}>
              {entry.total}
            </p>
            <div className="min-w-0 text-sm text-fg-secondary">
              {entry.dice.length > 0 && (
                <p>
                  {localDice(dice ?? '', labels)}: <strong className="realm-num text-fg">{entry.dice.join(entry.formula.startsWith('1d20') ? ' | ' : ' + ')}</strong>
                  {entry.mode !== 'normal' && ` (${labels[entry.mode]})`}
                </p>
              )}
              {entry.modifier !== 0 && entry.dice.length > 0 && (
                <p>
                  {t.bonus}: <strong className="realm-num text-fg">{entry.modifier > 0 ? `+${entry.modifier}` : `\u2212${Math.abs(entry.modifier)}`}</strong>
                </p>
              )}
              {natural && <p className={entry.natural === 'critical' ? 'font-semibold text-gold' : 'font-semibold text-danger'}>{natural}</p>}
              {shown.note && <p className="text-xs">{shown.note}</p>}
            </div>
          </div>
          {shown.shared && (
            <p className="flex items-center gap-2 text-xs text-fg-secondary">
              <Icon name="users" className="shrink-0" />
              {t.shared}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-2">
            {shown.action && (
              <Button
                icon="sparkles"
                onClick={() => {
                  const { action } = shown;
                  close();
                  action?.run();
                }}
              >
                {shown.action.label}
              </Button>
            )}
            {shown.again && (
              <Button icon="rotate-ccw" onClick={shown.again}>
                {t.again}
              </Button>
            )}
            <Button
              icon="history"
              onClick={() => {
                close();
                openRollList();
              }}
            >
              {labels.heading}
            </Button>
          </div>
        </section>
      )}
    </>
  );
}
