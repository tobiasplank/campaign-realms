/**
 * Damage or healing for several combatants at once, e.g. an area spell
 * (plan 20261215_plan_session_one_feedback.md, S1 quick input), for DM roles
 * in the combatants panel of the fight's stage.
 */
import { useRef, useState } from 'react';
import Button from '../base/Button';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { AmountField } from '../play/PlayPanel';

interface GroupHpProps {
  count: number;
  busy: boolean;
  dictionary: TranslationDictionary;
  onApply: (change: 'damage' | 'heal', amount: number) => void;
}

export default function GroupHp({ count, busy, dictionary, onApply }: GroupHpProps) {
  const play = dictionary.characters.play;
  const [amount, setAmount] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const value = Number.parseInt(amount, 10);
  const valid = Number.isInteger(value) && value > 0 && count > 0;
  const apply = (change: 'damage' | 'heal') => {
    if (!valid) return;
    onApply(change, value);
    setAmount('');
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line-gold bg-surface-sunken p-2" role="group" aria-label={formatMessage(dictionary.encounters.stage.picked, { count })}>
      <span className="basis-full text-2xs font-semibold text-fg-secondary">{formatMessage(dictionary.encounters.stage.picked, { count })}</span>
      <div className="w-28">
        <AmountField value={amount} onChange={setAmount} onEnter={() => apply('damage')} inputRef={input} t={play} />
      </div>
      <Button size="sm" variant="danger" icon="swords" disabled={!valid || busy} onClick={() => apply('damage')}>
        {play.damage}
      </Button>
      <Button size="sm" variant="primary" icon="heart" disabled={!valid || busy} onClick={() => apply('heal')}>
        {play.heal}
      </Button>
    </div>
  );
}
