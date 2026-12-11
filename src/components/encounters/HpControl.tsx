/**
 * Hit points of a monster or NPC in a running encounter (phase P6a), for DM
 * roles: shows the tracked values and applies damage, healing, temporary
 * hit points or a maximum (for NPCs without values).
 */
import { useRef, useState } from 'react';
import Button from '../base/Button';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import type { HitPoints, HpChange } from '../../lib/encounters/events';
import { AmountField } from '../play/PlayPanel';

interface HpControlProps {
  name: string;
  hp: HitPoints | null;
  busy: boolean;
  dictionary: TranslationDictionary;
  onChange: (change: HpChange, amount: number) => void;
}

export default function HpControl({ name, hp, busy, dictionary, onChange }: HpControlProps) {
  const t = dictionary.encounters.run;
  const play = dictionary.characters.play;
  const [amount, setAmount] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const value = Number.parseInt(amount, 10);
  const valid = Number.isInteger(value) && value > 0;
  const apply = (change: HpChange) => {
    if (!valid) return;
    onChange(change, value);
    setAmount('');
  };

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={formatMessage(t.hpFor, { name })}>
      <span className="min-w-24 font-mono text-sm text-fg-secondary">
        {hp ? formatMessage(t.hpValue, { hp: hp.hp, hpMax: hp.hpMax }) : t.hpUnknown}
        {hp && hp.temp > 0 && <span className="ml-1 text-accent">{formatMessage(t.hpTemp, { temp: hp.temp })}</span>}
      </span>
      <div className="w-28">
        <AmountField value={amount} onChange={setAmount} onEnter={() => apply(hp ? 'damage' : 'max')} inputRef={input} t={play} />
      </div>
      {hp ? (
        <>
          <Button size="sm" variant="danger" icon="swords" disabled={!valid || busy} onClick={() => apply('damage')}>
            {play.damage}
          </Button>
          <Button size="sm" variant="primary" icon="heart" disabled={!valid || busy || hp.hp >= hp.hpMax} onClick={() => apply('heal')}>
            {play.heal}
          </Button>
          <Button size="sm" variant="ghost" icon="shield" disabled={!valid || busy} onClick={() => apply('temp')}>
            {t.tempHp}
          </Button>
          <Button size="sm" variant="ghost" icon="pencil" disabled={!valid || busy} onClick={() => apply('max')}>
            {t.setMaxHp}
          </Button>
        </>
      ) : (
        <Button size="sm" variant="primary" icon="heart" disabled={!valid || busy} onClick={() => apply('max')}>
          {t.setMaxHp}
        </Button>
      )}
    </div>
  );
}
