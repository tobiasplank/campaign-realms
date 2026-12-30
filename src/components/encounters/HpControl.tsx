/**
 * Hit points of one combatant in a running encounter (phase P6a; redesign,
 * stage 7), for DM roles: damage, healing, temporary hit points and a value to
 * set (creatures: their maximum). Player characters' values count at once and
 * say while the player's device hasn't booked them; a wrong death is taken
 * back here.
 */
import { useState } from 'react';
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
import HpAmount from './HpAmount';

interface HpControlProps {
  name: string;
  hp: HitPoints | null;
  /** Player characters: no maximum (it comes from the sheet); changes wait for the owner's browser */
  pc?: { pending: number; awaiting: boolean; dead: boolean };
  busy: boolean;
  dictionary: TranslationDictionary;
  onChange: (change: HpChange, amount: number) => void;
  /** DM roles: corrects the death of a player character (S0, B1) */
  onRevive?: (hp: number, lowerExhaustion: boolean) => void;
  /** DM roles: sets a player character's hit points (S4) */
  onSet?: (hp: number) => void;
}

export default function HpControl({ name, hp, pc, busy, dictionary, onChange, onRevive, onSet }: HpControlProps) {
  const t = dictionary.encounters.run;
  const play = dictionary.characters.play;
  const [reviving, setReviving] = useState(false);
  const [reviveHp, setReviveHp] = useState(1);
  const [lower, setLower] = useState(false);
  const death = play.correctDeath;
  return (
    <div className="space-y-3">
      {pc && (pc.pending > 0 || pc.awaiting) && (
        <p className="flex items-center gap-1.5 text-2xs text-warning">
          <Icon name="hourglass" className="shrink-0" />
          {pc.pending > 0 ? formatMessage(t.pendingHp, { count: pc.pending }) : dictionary.encounters.pause.awaitingHint}
        </p>
      )}
      {pc?.dead && onRevive && (
        <>
          <Button icon="heart-pulse" disabled={busy} onClick={() => { setReviveHp(1); setLower(false); setReviving(true); }}>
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
                <Button onClick={() => setReviving(false)}>
                  {dictionary.ui.cancel}
                </Button>
                <Button variant="primary" icon="heart-pulse" disabled={busy} onClick={() => { onRevive(reviveHp, lower); setReviving(false); }}>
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
      <HpAmount
        dictionary={dictionary}
        label={formatMessage(t.hpFor, { name })}
        kinds={pc ? ['damage', 'heal', 'temp', 'set'] : hp ? ['damage', 'heal', 'temp', 'max'] : ['max']}
        hp={hp}
        busy={busy}
        onApply={(kind, amount) => (kind === 'set' ? onSet?.(amount) : onChange(kind, amount))}
      />
    </div>
  );
}
