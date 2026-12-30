/**
 * A roll in the dice stream (plan 20261219_plan_ui_feedback_round.md, 3.2),
 * shared by the cockpit chat and the dashboard board: who rolled for whom,
 * what for, the dice (dropped ones struck through) and the result in an
 * octagon badge; natural 20s and 1s stand out. Ability scores show their six
 * totals as tiles, the single dice behind a toggle. A roll that arrives live
 * (shown within seconds of being made) rolls in; a natural 20 lights up in
 * gold (plan F4, CSS in global.css, off with reduced motion).
 */
import { useState } from 'react';
import Icon, { type IconName } from '../../base/Icon';
import UserAvatar from '../../base/UserAvatar';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/rollStream';
import type { StreamRoll } from '../../../lib/campaign/rollStream';
import { formatMessage } from '../../../lib/ui/format';
import { rollView, type RollView, type ShownDie } from './rollLine';
import '../../../styles/play.css';
import '../../../styles/campaign.css';

/** A roll mounted this soon after it was made counts as live and animates */
const LIVE_MS = 8000;

const ICONS: Record<RollView['icon'], IconName> = { dices: 'dices', wand: 'wand', 'heart-pulse': 'heart-pulse', abilities: 'layout-grid' };

function Dice({ dice, label }: { dice: ShownDie[]; label: string }) {
  if (dice.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1" aria-label={label}>
      {dice.map((die, index) => (
        <span key={index} className={`realm-die${die.dropped ? ' realm-die--dropped' : ''}`}>
          {die.value}
        </span>
      ))}
    </span>
  );
}

interface RollEntryProps {
  roll: StreamRoll;
  dictionary: TranslationDictionary;
  time: Intl.DateTimeFormat;
  someone: string;
}

export default function RollEntry({ roll, dictionary, time, someone }: RollEntryProps) {
  const t = dictionary.rollStream;
  const view = rollView(roll, dictionary);
  const [open, setOpen] = useState(false);
  // Decided once on mount: older rolls (page load, history) stay still
  const [fresh] = useState(() => Math.abs(Date.now() - Date.parse(roll.createdAt)) < LIVE_MS);
  const player = roll.senderName || someone;
  const diceLabel = (dice: ShownDie[]) =>
    formatMessage(t.diceLabel, {
      dice: dice
        .filter((die) => !die.dropped)
        .map((die) => die.value)
        .join(', '),
      dropped: dice
        .filter((die) => die.dropped)
        .map((die) => die.value)
        .join(', ') || '–',
    });

  return (
    <div className="realm-roll-entry" data-natural={view.natural ?? undefined} data-fresh={fresh || undefined}>
      <UserAvatar src={null} name={player} size="sm" className="mt-0.5" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex items-baseline justify-between gap-2 text-2xs">
          <span className="min-w-0 truncate text-fg-muted">
            <span className="font-semibold text-fg-secondary">{player}</span>
            {' · '}
            {roll.characterName || t.unnamedCharacter}
          </span>
          <time className="shrink-0 text-fg-faint" dateTime={roll.createdAt}>
            {time.format(new Date(roll.createdAt))}
          </time>
        </p>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="flex items-start gap-1.5 text-xs font-semibold text-fg">
              <Icon name={ICONS[view.icon]} className="mt-0.5 shrink-0 text-accent" />
              <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                <span className="min-w-0 break-words">{view.title}</span>
                {view.marks.map((mark) => (
                  <span key={mark} className="realm-roll-mark">
                    {mark}
                  </span>
                ))}
              </span>
            </p>
            {!view.scores && (view.formula || view.dice.length > 0) && (
              <p className="flex flex-wrap items-center gap-1.5 text-2xs text-fg-muted">
                {view.formula && <span>{view.formula}</span>}
                <Dice dice={view.dice} label={diceLabel(view.dice)} />
              </p>
            )}
          </div>
          {view.result !== null && !view.scores && <span className="realm-roll-result">{view.result}</span>}
        </div>
        {view.scores && (
          <>
            <ol className="grid grid-cols-6 gap-1" aria-label={t.scoresLabel}>
              {view.scores.map((score, index) => (
                <li key={index} className="realm-score-tile">
                  <span className="text-sm font-bold text-gold">{score.total}</span>
                  {open && <Dice dice={score.dice} label={diceLabel(score.dice)} />}
                </li>
              ))}
            </ol>
            <button type="button" className="realm-details-link text-2xs" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
              {open ? t.hideDice : t.showDice}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
