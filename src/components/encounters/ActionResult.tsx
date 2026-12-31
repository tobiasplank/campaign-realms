/**
 * The result of one action in a running encounter as a card (plan
 * 20261215_plan_encounter_gui.md, G4): who used what on whom, the d20s with
 * the dropped one struck through on advantage or disadvantage, the total,
 * hit, miss or critical hit, and the damage only once the attack hit. Saves
 * and effects show their short result.
 */
import Button from '../base/Button';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import { naturalOf } from '../../lib/encounters/events';
import type { AttackRecord } from '../../lib/encounters/state';
import type { Say } from '../../lib/ui/address';
import { formatMessage } from '../../lib/ui/format';
import { resultText } from './resultText';
import '../../styles/fight.css';

interface ActionResultProps {
  record: AttackRecord;
  dictionary: TranslationDictionary;
  say: Say;
  /** The attacker's owner rolls the damage of a hit as its own step (G4) */
  onDamage?: (record: AttackRecord) => void;
  busy?: boolean;
  /** A hint for the attacker under the result (Weapon Mastery, G4) */
  note?: string;
}

export default function ActionResult({ record, dictionary, say, onDamage, busy = false, note }: ActionResultProps) {
  const t = dictionary.encounters.attack;
  const play = dictionary.characters.play;
  const title = say(record.kind === 'attack' ? t.card.strike : t.card.title, { actor: record.pid, target: record.target }, { action: record.name });
  if (record.kind !== 'attack' || !record.dice || !record.mode) {
    return (
      <li className="realm-action-result">
        <span className="text-xs text-fg-secondary">{title}</span>
        <span className="font-serif text-base font-semibold text-heading">{resultText(record, dictionary)}</span>
      </li>
    );
  }
  const kept = naturalOf(record.mode, record.dice);
  const keptIndex = record.dice.indexOf(kept);
  const mod = record.total - record.natural;
  const landed = record.outcome === 'hit' || record.outcome === 'half';
  const verdict =
    record.outcome === 'pending'
      ? t.pending
      : record.outcome === 'hit' && record.critical
        ? t.card.critical
        : t.outcomes[record.outcome];
  const tone = record.outcome === 'pending' ? 'pending' : record.critical && record.outcome === 'hit' ? 'critical' : landed ? 'hit' : 'miss';
  return (
    <li className="realm-action-result">
      <span className="text-xs text-fg-secondary">{title}</span>
      <span className="flex flex-wrap items-center gap-2">
        {record.dice.map((die, index) => (
          <span key={index} className="realm-fight-die" data-dropped={record.dice!.length > 1 && index !== keptIndex ? 'true' : undefined} data-crit={die === 20 && index === keptIndex ? 'true' : undefined}>
            {die}
            {record.dice!.length > 1 && index !== keptIndex && <span className="sr-only"> {t.card.dropped}</span>}
          </span>
        ))}
        {record.mode !== 'normal' && <span className="text-2xs text-fg-muted">{record.mode === 'advantage' ? play.advantage : play.disadvantage}</span>}
        <span className="realm-fight-number text-xl">{mod >= 0 ? `+ ${mod}` : `- ${Math.abs(mod)}`}</span>
        <span className="realm-fight-number text-3xl">= {record.total}</span>
        <span className="realm-action-verdict" data-tone={tone}>
          <Icon name={tone === 'pending' ? 'hourglass' : tone === 'miss' ? 'shield' : 'swords'} />
          {verdict}
        </span>
        {landed && record.applied > 0 && <span className="font-semibold text-danger">{formatMessage(t.card.damage, { amount: record.applied })}</span>}
        {record.later && record.outcome === 'pending' && <span className="text-2xs text-fg-muted">{t.damageLater.waiting}</span>}
      </span>
      {record.rerolls?.map((entry) => (
        <span key={entry.pid} className="text-2xs text-fg-muted">
          {entry.keep === 'open' ? say(t.reroll.open, { name: entry.pid }, { old: entry.old, die: entry.die }) : say(t.reroll.done, { name: entry.pid }, { old: entry.old, die: entry.die, kept: entry.keep === 'new' ? entry.die : entry.old })}
        </span>
      ))}
      {record.later && landed && onDamage && (
        <Button variant="primary" size="sm" icon="dices" className="justify-self-start" disabled={busy} onClick={() => onDamage(record)}>
          {t.damageLater.roll}
        </Button>
      )}
      {note && <p className="text-xs text-fg-secondary">{note}</p>}
    </li>
  );
}
