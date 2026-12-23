/**
 * A roll a DM role asked for (play requests): the player sees which roll,
 * picks advantage or disadvantage and rolls it with their own roller, or
 * declines. Several asks wait in order. A roll asked with a follow-up
 * (`then: 'heal'`) applies it here, in the owner's browser.
 */
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import { formatMessage } from '../../lib/ui/format';
import { RollModeSwitch } from './PlayPanel';
import type { Roller } from './useRoller';
import type { AskedRoll } from './usePlayRequests';
import '../../styles/play.css';

const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));

interface RollAskDialogProps {
  asks: AskedRoll[];
  roller: Roller;
  onDone: (id: string) => void;
  /** Heals the character after a roll asked with `then: 'heal'` (a potion a DM role used) */
  onHeal: (amount: number) => void;
  dictionary: TranslationDictionary;
}

export default function RollAskDialog({ asks, roller, onDone, onHeal, dictionary }: RollAskDialogProps) {
  const t = dictionary.characters.play.requests;
  const ask = asks[0];
  if (!ask) return null;
  const { roll } = ask;
  const value = roll.type === 'd20' ? `d20 ${signed(roll.modifier)}` : roll.formula;
  const rollNow = () => {
    if (roll.type === 'd20') roller.d20(roll.kind, roll.label, roll.modifier, roll.ability);
    else {
      const entry = roller.formula(roll.kind, roll.label, roll.formula, { ...(roll.critical ? { critical: true } : {}), ...(roll.percent !== undefined ? { percent: roll.percent } : {}) });
      if (entry && roll.then === 'heal') onHeal(entry.total);
    }
    onDone(ask.id);
  };
  return (
    <Dialog
      open
      title={t.rollTitle}
      description={asks.length > 1 ? formatMessage(t.more, { count: asks.length - 1 }) : undefined}
      onClose={() => onDone(ask.id)}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={() => onDone(ask.id)}>
            {t.decline}
          </Button>
          <Button variant="primary" size="sm" icon="dices" onClick={rollNow}>
            {t.roll}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-fg-secondary">{t.rollHint}</p>
        <div className="realm-tile flex items-center justify-between gap-4 p-4">
          <span className="font-semibold text-heading">{roll.label}</span>
          <span className="font-mono text-lg font-bold text-fg">{value}</span>
        </div>
        {roll.type === 'd20' && <RollModeSwitch roller={roller} dictionary={dictionary} />}
      </div>
    </Dialog>
  );
}
