/**
 * Damage, healing or set hit points for several combatants at once, e.g. an
 * area spell (plan 20261215_plan_session_one_feedback.md, S1 quick input), for
 * DM roles above the order; setting gives player characters the DM's final
 * word (S4).
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { formatMessage } from '../../lib/ui/format';
import HpAmount from './HpAmount';

interface GroupHpProps {
  count: number;
  busy: boolean;
  dictionary: TranslationDictionary;
  /** `set`: the hit points every chosen combatant ends at (creatures at most their maximum) */
  onApply: (change: 'damage' | 'heal' | 'set', amount: number) => void;
}

const KINDS = ['damage', 'heal', 'set'] as const;

export default function GroupHp({ count, busy, dictionary, onApply }: GroupHpProps) {
  const picked = formatMessage(dictionary.encounters.stage.picked, { count });
  return (
    <div className="space-y-2">
      <p className="text-sm font-bold" role="status">
        {picked}
      </p>
      <HpAmount
        dictionary={dictionary}
        label={picked}
        kinds={KINDS}
        hp={null}
        busy={busy || count === 0}
        onApply={(kind, amount) => {
          if (kind === 'damage' || kind === 'heal' || kind === 'set') onApply(kind, amount);
        }}
      />
    </div>
  );
}
