/**
 * Hit points of a monster or NPC in a running encounter (phase P6a), for DM
 * roles: shows the tracked values and applies damage, healing, temporary
 * hit points or a maximum (for NPCs without values). Player characters'
 * hit points can also be set (S4); the values count at once and say while
 * the player's device hasn't booked them.
 */
import { useRef, useState } from 'react';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import { formatMessage } from '../../lib/ui/format';
import type { HitPoints, HpChange } from '../../lib/encounters/events';
import { AmountField } from '../play/PlayPanel';

interface HpControlProps {
  name: string;
  hp: HitPoints | null;
  /** Player characters: no maximum (it comes from the sheet); changes wait for the owner's browser */
  pc?: { pending: number; awaiting: boolean; dying: boolean; dead: boolean };
  busy: boolean;
  dictionary: TranslationDictionary;
  onChange: (change: HpChange, amount: number) => void;
  /** Temporary hit points and the maximum too (corrections); otherwise only damage and healing */
  full?: boolean;
  /** DM roles: corrects the death of a player character (S0, B1) */
  onRevive?: (hp: number, lowerExhaustion: boolean) => void;
  /** DM roles: sets a player character's hit points (S4) */
  onSet?: (hp: number) => void;
}

export default function HpControl({ name, hp, pc, busy, dictionary, onChange, full = true, onRevive, onSet }: HpControlProps) {
  const t = dictionary.encounters.run;
  const play = dictionary.characters.play;
  const [amount, setAmount] = useState('');
  const [reviving, setReviving] = useState(false);
  const [reviveHp, setReviveHp] = useState(1);
  const [lower, setLower] = useState(false);
  const death = play.correctDeath;
  const input = useRef<HTMLInputElement>(null);
  const value = Number.parseInt(amount, 10);
  const valid = Number.isInteger(value) && value > 0;
  const settable = Number.isInteger(value) && value >= 0 && (!hp || value <= hp.hpMax);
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
      {pc && (pc.pending > 0 || pc.awaiting) && (
        <span className="inline-flex items-center gap-1 text-2xs text-warning">
          <Icon name="hourglass" />
          {pc.pending > 0 ? formatMessage(t.pendingHp, { count: pc.pending }) : dictionary.encounters.pause.awaitingHint}
        </span>
      )}
      {pc?.dead && onRevive && (
        <>
          <Button size="sm" variant="secondary" icon="heart-pulse" disabled={busy} onClick={() => { setReviveHp(1); setLower(false); setReviving(true); }}>
            {death.action}
          </Button>
          <Dialog
            open={reviving}
            title={death.title}
            description={death.text}
            onClose={() => setReviving(false)}
            closeLabel={dictionary.ui.close}
            footer={
              <>
                <Button variant="ghost" size="sm" onClick={() => setReviving(false)}>
                  {dictionary.ui.cancel}
                </Button>
                <Button variant="primary" size="sm" icon="heart-pulse" disabled={busy} onClick={() => { onRevive(reviveHp, lower); setReviving(false); }}>
                  {death.confirm}
                </Button>
              </>
            }
          >
            <div className="space-y-4">
              <NumberStepper label={death.hp} decreaseLabel={play.hpDown} increaseLabel={play.hpUp} value={reviveHp} min={1} max={hp?.hpMax ?? 1} onChange={setReviveHp} typeable />
              <Checkbox checked={lower} onChange={setLower} label={death.lowerExhaustion} description={death.lowerExhaustionEncounter} />
            </div>
          </Dialog>
        </>
      )}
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
          {pc && onSet && (
            <Button
              size="sm"
              variant="ghost"
              icon="pencil"
              disabled={!settable || busy}
              onClick={() => {
                onSet(value);
                setAmount('');
              }}
            >
              {t.setHp}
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
