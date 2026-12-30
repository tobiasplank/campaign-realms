/**
 * Damage, healing, temporary hit points or a value to set (redesign, stage 7):
 * what it is, one large number that can be typed, what remains after it, and
 * the button that does it. One combatant (HpControl.tsx) and several at once
 * (GroupHp.tsx) share it.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import SegmentedControl from '../base/SegmentedControl';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import type { HitPoints } from '../../lib/encounters/events';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/fight.css';

export type AmountKind = 'damage' | 'heal' | 'temp' | 'set' | 'max';

/** Larger than any hit points a sheet or stat block reaches */
const AMOUNT_MAX = 999;

interface HpAmountProps {
  dictionary: TranslationDictionary;
  /** Whom it is about */
  label: string;
  kinds: readonly AmountKind[];
  /** The hit points now, where they are known */
  hp: HitPoints | null;
  busy: boolean;
  onApply: (kind: AmountKind, amount: number) => void;
}

/** Hit points after the change; temporary ones take damage first */
function hpAfter(kind: AmountKind, amount: number, { hp, hpMax, temp }: HitPoints): number | null {
  if (kind === 'damage') return Math.max(0, hp - Math.max(0, amount - temp));
  if (kind === 'heal') return Math.min(hpMax, hp + amount);
  return kind === 'set' ? Math.min(hpMax, amount) : null;
}

export default function HpAmount({ dictionary, label, kinds, hp, busy, onApply }: HpAmountProps) {
  const t = dictionary.encounters.run.amount;
  const [chosen, setChosen] = useState<AmountKind>('damage');
  const [amount, setAmount] = useState<number | null>(null);
  const kind = kinds.includes(chosen) ? chosen : kinds[0];
  const most = kind === 'set' && hp ? hp.hpMax : AMOUNT_MAX;
  // Nothing is entered at first and after each change, so a second quick press changes nothing
  const value = Math.min(amount ?? (hp && kind === 'set' ? hp.hp : 0), most);
  const nothing = amount === null || (kind !== 'set' && value === 0);
  const after = hp && hpAfter(kind, value, hp);
  return (
    <form
      className="realm-fight-amount"
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || nothing) return;
        onApply(kind, value);
        setAmount(null);
      }}
    >
      {kinds.length > 1 && <SegmentedControl label={t.kind} options={kinds.map((entry) => ({ value: entry, label: t.kinds[entry] }))} value={kind} onChange={setChosen} />}
      <NumberStepper value={value} min={0} max={most} onChange={setAmount} label={t.kinds[kind]} decreaseLabel={t.less} increaseLabel={t.more} typeable />
      <p className="text-center text-2xs text-fg-secondary">
        <Icon name="pencil" className="mr-1 inline-block align-[-0.15em]" />
        {t.typed}
        {hp && after !== null && <span className="block text-sm text-fg">{formatMessage(t.after, { hp: after, hpMax: hp.hpMax })}</span>}
      </p>
      <Button type="submit" icon="check" disabled={busy || nothing || (after !== null && hp !== null && kind !== 'damage' && after === hp.hp)}>
        {formatMessage(t.apply[kind], { amount: value })}
      </Button>
    </form>
  );
}
