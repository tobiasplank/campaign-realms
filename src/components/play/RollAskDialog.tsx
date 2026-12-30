/**
 * A roll a DM role asked for (play requests): the player sees which roll,
 * picks advantage or disadvantage and rolls it with their own roller, or
 * declines. Closing puts it aside (AskedRolls.tsx): it may have opened under
 * a click that meant something else. Several asks wait in order.
 */
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/asks';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import { localDice } from '../../lib/play/dice';
import type { RollAsk } from '../../lib/play/requests';
import { formatMessage } from '../../lib/ui/format';
import { RollModeSwitch } from './playParts';
import type { Roller } from './useRoller';
import '../../styles/play.css';

const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));

interface RollAskDialogProps {
  roll: RollAsk;
  /** How many wait behind this one */
  more: number;
  /** Whose roll it is, where the member has more than one character */
  character: string | null;
  roller: Roller;
  busy: boolean;
  onRoll: () => void;
  onDecline: () => void;
  onClose: () => void;
  dictionary: TranslationDictionary;
}

export default function RollAskDialog({ roll, more, character, roller, busy, onRoll, onDecline, onClose, dictionary }: RollAskDialogProps) {
  const t = dictionary.characters.play.requests;
  const value = localDice(roll.type === 'd20' ? `1d20${roll.modifier === 0 ? '' : signed(roll.modifier)}` : roll.formula, dictionary.characters.rolls);
  return (
    <Dialog
      open
      title={character ? formatMessage(dictionary.asks.rollTitleFor, { character }) : t.rollTitle}
      description={more > 0 ? formatMessage(t.more, { count: more }) : undefined}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onDecline}>
            {t.decline}
          </Button>
          <Button variant="primary" size="sm" icon="dices" disabled={busy} onClick={onRoll}>
            {t.roll}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-fg-secondary">{t.rollHint}</p>
        <div className="realm-surface flex items-center justify-between gap-4 px-5 py-4">
          <span className="font-semibold text-heading">{roll.label}</span>
          <span className="font-serif text-2xl font-semibold text-heading">{value}</span>
        </div>
        {roll.type === 'd20' && <RollModeSwitch roller={roller} dictionary={dictionary} plain />}
      </div>
    </Dialog>
  );
}
