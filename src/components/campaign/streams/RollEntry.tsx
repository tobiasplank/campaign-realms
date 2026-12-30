/**
 * A roll in the column "At the table" (plan 20261219_plan_ui_feedback_round.md,
 * 3.2; redesign, stage 5): who rolled, what for, the dice (dropped ones struck
 * through) and the result as a large number. Ability scores show their six
 * totals, the single dice behind a toggle. A roll that arrives live (shown
 * within seconds of being made) rolls in; a natural 20 lights up in gold (plan
 * F4, campaign.css, off with reduced motion).
 */
import { useState } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/rollStream';
import type { StreamRoll } from '../../../lib/campaign/rollStream';
import { formatMessage } from '../../../lib/ui/format';
import type { OverviewPeople } from '../../../lib/campaign/overviewPeople';
import { rollView, type ShownDie } from './rollLine';
import TableFace from './TableFace';
import '../../../styles/campaign.css';

/** A roll mounted this soon after it was made counts as live and animates */
const LIVE_MS = 8000;

/** "(15, 4)": what fell, a dropped die struck through */
function Dice({ dice, label }: { dice: ShownDie[]; label: string }) {
  if (dice.length === 0) return null;
  return (
    <span className="realm-line__dice" role="img" aria-label={label}>
      {'('}
      {dice.map((die, index) => (
        <span key={index}>
          {index > 0 && ', '}
          {die.dropped ? <s>{die.value}</s> : die.value}
        </span>
      ))}
      {')'}
    </span>
  );
}

interface RollEntryProps {
  roll: StreamRoll;
  dictionary: TranslationDictionary;
  time: Intl.DateTimeFormat;
  someone: string;
  people: Pick<OverviewPeople, 'faces' | 'avatars'>;
}

export default function RollEntry({ roll, dictionary, time, someone, people }: RollEntryProps) {
  const t = dictionary.rollStream;
  const view = rollView(roll, dictionary);
  const [open, setOpen] = useState(false);
  // Decided once on mount: older rolls (page load, history) stay still
  const [fresh] = useState(() => Math.abs(Date.now() - Date.parse(roll.createdAt)) < LIVE_MS);
  const player = roll.senderName || someone;
  const name = roll.characterName || player;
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
    <div className="realm-line" data-natural={view.natural ?? undefined} data-fresh={fresh || undefined}>
      <TableFace people={people} senderId={roll.senderId} characterName={roll.characterName} className="realm-line__face" />
      <div className="realm-line__text">
        <p className="realm-line__who">
          <strong title={player}>{name}</strong> <time dateTime={roll.createdAt}>{time.format(new Date(roll.createdAt))}</time>
        </p>
        <p>
          {view.title}
          {!view.scores && view.formula && <span className="realm-line__dice"> {view.formula}</span>}
          {!view.scores && view.dice.length > 0 && <> <Dice dice={view.dice} label={diceLabel(view.dice)} /></>}
        </p>
        {view.marks.length > 0 && <p className="realm-line__mark">{view.marks.join(', ')}</p>}
        {view.scores && (
          <>
            <ol className="realm-line__scores" aria-label={t.scoresLabel}>
              {view.scores.map((score, index) => (
                <li key={index}>
                  <span className="realm-line__result">{score.total}</span>
                  {open && <Dice dice={score.dice} label={diceLabel(score.dice)} />}
                </li>
              ))}
            </ol>
            <button type="button" className="realm-details-link" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
              {open ? t.hideDice : t.showDice}
            </button>
          </>
        )}
      </div>
      {view.result !== null && !view.scores && <span className="realm-line__result">{view.result}</span>}
    </div>
  );
}
