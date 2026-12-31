/**
 * The result of a roll on the sheet (redesign, stage 6): the total large,
 * its dice and bonus beside it, once more and the latest rolls below. It
 * covers nothing that must be used, closes by itself and stays while someone
 * points at it, touches it or has the focus in it. Loaded later; until then,
 * and behind open windows, rolls show as toasts (lib/play/rollCard.ts).
 */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/rollCard';
import { localDice } from '../../lib/play/dice';
import type { RollEntry } from '../../lib/play/rollLog';
import { joinRolls, openRollList, registerRollCard, type ShownRoll } from '../../lib/play/rollCard';
import { formatMessage } from '../../lib/ui/format';
import { dismissRollToasts, PLACE_TOASTS } from '../../lib/ui/toast';
import { rollDetail } from './useRoller';
import '../../styles/play.css';

const placeToasts = () => window.dispatchEvent(new Event(PLACE_TOASTS));

/** How long a result stays untouched */
const STAY_MS = 7000;

export default function RollCard({ dictionary }: { dictionary: TranslationDictionary }) {
  const t = dictionary.rollCard;
  const labels = dictionary.characters.rolls;
  const [shown, setShown] = useState<readonly ShownRoll[]>([]);
  const [held, setHeld] = useState(false);
  const card = useRef<HTMLElement>(null);
  const close = useCallback(() => {
    setShown([]);
    setHeld(false);
  }, []);
  useEffect(() => registerRollCard((roll) => {
    // An attack rolled in a window stood there as a message; its damage now is the news
    dismissRollToasts();
    setShown((before) => joinRolls(before, roll));
  }), []);
  useEffect(() => {
    if (shown.length === 0 || held) return;
    const timer = window.setTimeout(close, STAY_MS);
    return () => window.clearTimeout(timer);
  }, [shown, held, close]);
  useEffect(() => {
    if (shown.length > 0) placeToasts();
  }, [shown]);
  // The page's end scrolls free above it, however high it is (campaign-head.css, global.css)
  const visible = shown.length > 0;
  useEffect(() => {
    const element = card.current;
    if (!visible || !element) return;
    const root = document.documentElement.style;
    const size = new ResizeObserver(() => root.setProperty('--realm-roll-card-height', `${element.offsetHeight}px`));
    size.observe(element);
    return () => {
      size.disconnect();
      root.removeProperty('--realm-roll-card-height');
    };
  }, [visible]);
  useEffect(() => {
    if (shown.length === 0) return;
    const onKey = (event: KeyboardEvent) => {
      // A window above it closes first
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog:modal')) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown, close]);

  const label = shown[0]?.entry.label;
  const naturalOf = ({ natural }: RollEntry) => (natural === 'critical' ? labels.critical : natural === 'fumble' ? labels.fumble : null);
  const spoken = ({ entry, note, group }: ShownRoll) => [formatMessage(labels.result, { label: entry.label, total: entry.total }), group?.part, rollDetail(entry, labels), naturalOf(entry), note].filter(Boolean).join(' · ');

  return (
    <>
      {/* The words of a new roll; the card itself holds buttons and is no live region */}
      <p className="sr-only" role="status">
        {shown.map((roll) => (
          <span key={roll.entry.id}>{spoken(roll)} </span>
        ))}
      </p>
      {label !== undefined && (
        <section
          ref={card}
          className="realm-roll-card"
          data-keep-clear
          onAnimationEnd={placeToasts}
          aria-label={label}
          onPointerEnter={() => setHeld(true)}
          onPointerDown={() => setHeld(true)}
          onPointerLeave={() => setHeld(card.current?.contains(document.activeElement) ?? false)}
          onFocus={() => setHeld(true)}
          onBlur={(event) => setHeld(event.currentTarget.contains(event.relatedTarget))}
        >
          <header className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 pt-1.5 font-serif text-xl leading-tight font-medium text-heading [overflow-wrap:anywhere]">{label}</h2>
            <Button icon="close" aria-label={dictionary.ui.close} onClick={close} />
          </header>
          <div className="realm-roll-card__body">
            {shown.map(({ entry, note, group }, index) => (
              <div key={index} className="flex items-center gap-5">
                <p className="realm-roll-card__total realm-num" data-natural={entry.natural} data-part={shown.length > 1 || undefined} key={entry.id}>
                  {entry.total}
                </p>
                <div className="min-w-0 text-sm text-fg-secondary">
                  {group?.part && <p className="font-semibold text-fg">{group.part}</p>}
                  {entry.dice.length > 0 && (
                    <p>
                      {localDice(entry.formula.replace(/\s*[+-]\s*\d+(?=$|\s)/, ''), labels)}: <strong className="realm-num text-fg">{entry.dice.join(entry.formula.startsWith('1d20') ? ' | ' : ' + ')}</strong>
                      {entry.mode !== 'normal' && ` (${labels[entry.mode]})`}
                    </p>
                  )}
                  {entry.modifier !== 0 && entry.dice.length > 0 && (
                    <p>
                      {t.bonus}: <strong className="realm-num text-fg">{entry.modifier > 0 ? `+${entry.modifier}` : `\u2212${Math.abs(entry.modifier)}`}</strong>
                    </p>
                  )}
                  {naturalOf(entry) && <p className={entry.natural === 'critical' ? 'font-semibold text-gold' : 'font-semibold text-danger'}>{naturalOf(entry)}</p>}
                  {note && <p className="text-xs">{note}</p>}
                </div>
              </div>
            ))}
            {shown.some(({ shared }) => shared) && (
              <p className="flex items-center gap-2 text-xs text-fg-secondary">
                <Icon name="users" className="shrink-0" />
                {t.shared}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-2">
              {shown.map(({ entry, action, group, again }) => (
                <Fragment key={entry.id}>
                  {action && (
                    <Button
                      icon="sparkles"
                      onClick={() => {
                        // The others of its group stay, the new result takes its place
                        if (shown.length === 1) close();
                        action.run();
                      }}
                    >
                      {group?.part ? `${group.part}: ${action.label}` : action.label}
                    </Button>
                  )}
                  {again && (
                    <Button icon="rotate-ccw" onClick={again}>
                      {t.again}
                    </Button>
                  )}
                </Fragment>
              ))}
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
          </div>
        </section>
      )}
    </>
  );
}
