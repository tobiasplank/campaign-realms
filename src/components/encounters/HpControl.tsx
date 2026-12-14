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
  /** Player characters: no maximum (it comes from the sheet); changes wait for the owner's browser */
  pc?: { pending: number; dying: boolean; dead: boolean };
  busy: boolean;
  dictionary: TranslationDictionary;
  onChange: (change: HpChange, amount: number) => void;
  /** Temporary hit points and the maximum too (corrections); otherwise only damage and healing */
  full?: boolean;
}

export default function HpControl({ name, hp, pc, busy, dictionary, onChange, full = true }: HpControlProps) {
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
        {pc?.dead && <span className="ml-1 text-danger">{t.dead}</span>}
        {pc?.dying && !pc.dead && <span className="ml-1 text-warning">{t.dying}</span>}
      </span>
      {pc && pc.pending > 0 && <span className="text-2xs text-fg-muted">{formatMessage(t.pendingHp, { count: pc.pending })}</span>}
      <div className="w-28">
        <AmountField value={amount} onChange={setAmount} onEnter={() => apply(hp || pc ? 'damage' : 'max')} inputRef={input} t={play} />
      </div>
      {hp || pc ? (
        <>
          <Button size="sm" variant="danger" icon="swords" disabled={!valid || busy} onClick={() => apply('damage')}>
            {play.damage}
          </Button>
          <Button size="sm" variant="primary" icon="heart" disabled={!valid || busy || (!pc && !!hp && hp.hp >= hp.hpMax)} onClick={() => apply('heal')}>
            {play.heal}
          </Button>
          {full && (
            <Button size="sm" variant="ghost" icon="shield" disabled={!valid || busy} onClick={() => apply('temp')}>
              {t.tempHp}
            </Button>
          )}
          {full && !pc && (
            <Button size="sm" variant="ghost" icon="pencil" disabled={!valid || busy} onClick={() => apply('max')}>
              {t.setMaxHp}
            </Button>
          )}
        </>
      ) : (
        <Button size="sm" variant="primary" icon="heart" disabled={!valid || busy} onClick={() => apply('max')}>
          {t.setMaxHp}
        </Button>
      )}
    </div>
  );
}
