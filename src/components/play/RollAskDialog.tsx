/**
 * A roll a DM role asked for (play requests): the player sees which roll,
 * picks advantage or disadvantage and rolls it with their own roller, or
 * declines. Several asks wait in order.
 */
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { RollModeSwitch } from './PlayPanel';
import type { Roller } from './useRoller';
import type { AskedRoll } from './usePlayRequests';

const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));

export default function RollAskDialog({ asks, roller, onDone, dictionary }: { asks: AskedRoll[]; roller: Roller; onDone: (id: string) => void; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.play.requests;
  const ask = asks[0];
  if (!ask) return null;
  const { roll } = ask;
  const value = roll.type === 'd20' ? `d20 ${signed(roll.modifier)}` : roll.formula;
  const rollNow = () => {
    if (roll.type === 'd20') roller.d20(roll.kind, roll.label, roll.modifier, roll.ability);
    else roller.formula(roll.kind, roll.label, roll.formula, { ...(roll.critical ? { critical: true } : {}), ...(roll.percent !== undefined ? { percent: roll.percent } : {}) });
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
