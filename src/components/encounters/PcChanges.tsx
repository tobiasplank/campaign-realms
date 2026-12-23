/**
 * Changes DM roles may take back on a player character in a running
 * encounter (plan 20261215_plan_session_one_feedback.md, S4): their own
 * hit point changes and the character's death save rolls, newest first.
 * Taking one back sends `pcundo`; the owner's browser derives the hit
 * points as if it never happened. Attacks are taken back in the log.
 */
import Button from '../base/Button';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { formatMessage } from '../../lib/ui/format';
import { undoablePcEffect, type PcEffect } from '../../lib/encounters/state';

const SHOWN = 6;

interface PcChangesProps {
  pid: string;
  effects: readonly PcEffect[];
  /** Last event before the latest pause: what came to be until then is final */
  after: number;
  busy: boolean;
  dictionary: TranslationDictionary;
  onTakeBack: (seq: number) => void;
}

function changeText(effect: PcEffect, t: TranslationDictionary['encounters']['run']['pcChanges']): string | null {
  switch (effect.change) {
    case 'damage':
      return formatMessage(t.damage, { amount: effect.amount });
    case 'heal':
      return formatMessage(t.heal, { amount: effect.amount });
    case 'temp':
      return formatMessage(t.temp, { amount: effect.amount });
    case 'revive':
      return formatMessage(t.revive, { amount: effect.amount });
    case 'set':
      return formatMessage(t.set, { amount: effect.hp });
    case 'deathsave':
      return formatMessage(t.deathSave, { die: effect.die });
    default:
      return null;
  }
}

export default function PcChanges({ pid, effects, after, busy, dictionary, onTakeBack }: PcChangesProps) {
  const t = dictionary.encounters.run.pcChanges;
  const shown = effects
    .filter((effect) => effect.pid === pid && effect.born > after && undoablePcEffect(effect))
    .slice(-SHOWN)
    .reverse()
    .flatMap((effect) => {
      const text = changeText(effect, t);
      return text ? [{ effect, text }] : [];
    });
  if (shown.length === 0) return null;
  return (
    <section className="space-y-1.5" aria-label={t.title}>
      <h3 className="text-xs font-semibold text-fg-secondary">{t.title}</h3>
      <p className="text-2xs text-fg-muted">{t.hint}</p>
      <ul className="space-y-1">
        {shown.map(({ effect, text }) => (
          <li key={effect.seq} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-sunken px-2 py-1 text-xs text-fg-secondary">
            <span>{text}</span>
            <Button size="sm" variant="ghost" icon="undo" disabled={busy} aria-label={formatMessage(t.takeBackLabel, { change: text })} onClick={() => onTakeBack(effect.seq)}>
              {t.takeBack}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
