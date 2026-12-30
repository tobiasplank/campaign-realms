/**
 * The window for damage, healing and temporary hit points (redesign, stage
 * 6): one amount, what it does to the hit points before it counts, and one
 * button that names it; the rules open beside it. Opened by the buttons of the PlayPanel.
 */
import { useCallback, useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import DetailDrawer from '../base/DetailDrawer';
import Dialog from '../base/Dialog';
import SegmentedControl from '../base/SegmentedControl';
import Toggle from '../base/Toggle';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/sheetInfo';
import { applyDamage, currentHp, heal, isDying, PLAY_LIMITS, setTempHp, spentHitDice, type CharacterPlayState, type PlayLimits } from '../../lib/play/state';
import { localDice } from '../../lib/play/dice';
import { formatMessage } from '../../lib/ui/format';
import { StatFacts } from '../character/sheet/CoreStats';
import AmountStepper from './AmountStepper';
import HitPointBar from './HitPointBar';

export type HitPointChange = 'damage' | 'heal' | 'temp';

export default function HitPointDialog({
  kind: first,
  state,
  limits,
  onChange,
  onClose,
  creature = false,
  dictionary,
}: {
  kind: HitPointChange;
  state: CharacterPlayState;
  limits: PlayLimits;
  onChange: (next: CharacterPlayState) => void;
  onClose: () => void;
  /** Stat blocks make no death saves, so no hit at 0 hit points counts twice */
  creature?: boolean;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.characters.play;
  const w = t.hitPointWindow;
  const info = dictionary.sheetInfo.stats;
  const [about, setAbout] = useState(false);
  const closeAbout = useCallback(() => setAbout(false), []);
  const [kind, setKind] = useState(first);
  const [amount, setAmount] = useState<number | null>(null);
  const [critical, setCritical] = useState(false);
  const hp = currentHp(state, limits);
  const dying = isDying(state, limits) && !creature;
  const value = amount ?? 0;
  const next = kind === 'damage' ? applyDamage(state, limits, value, dying && critical) : kind === 'heal' ? heal(state, limits, value) : value > state.tempHp ? setTempHp(state, value) : state;
  const after = currentHp(next, limits);
  const possible = value > 0 && next !== state;
  const absorbed = state.tempHp - next.tempHp;

  const apply = () => {
    if (!possible) return;
    onChange(next);
    onClose();
  };
  const notes = [
    kind === 'damage' && absorbed > 0 && formatMessage(value > absorbed ? w.tempFirst : w.tempOnly, { temp: absorbed, own: value - absorbed }),
    kind === 'temp' && (value > 0 && value <= state.tempHp ? formatMessage(t.tempKept, { amount: state.tempHp }) : w.tempHint),
    kind !== 'temp' && (dying && kind === 'damage' ? w.dyingHint : formatMessage(kind === 'heal' && state.tempHp > 0 ? w.afterWithTemp : w.after, { result: '\n' })),
  ].filter((note) => note !== false);

  return (
    <Dialog open title={t.hitPoints} onClose={onClose} closeLabel={dictionary.ui.close} size="sm">
      <div className="space-y-4 text-center">
        <HitPointBar hp={after} max={limits.maxHp} temp={next.tempHp} before={hp} tempValue={`+${next.tempHp}`}>
          {formatMessage(t.hpOf, { value: after, max: limits.maxHp })}
        </HitPointBar>
        <SegmentedControl
          label={w.kind}
          value={kind}
          onChange={setKind}
          options={[
            { value: 'damage', label: t.damage },
            { value: 'heal', label: t.heal },
            { value: 'temp', label: t.tempHp },
          ]}
        />
        <AmountStepper value={amount} onChange={setAmount} onEnter={apply} max={PLAY_LIMITS.hitPoints} label={t.amount} downLabel={t.amountDown} upLabel={t.amountUp} />
        <div className="text-xs text-fg-secondary" aria-live="polite">
          <p className="hidden items-center justify-center gap-1.5 text-fg-muted pointer-coarse:flex" aria-hidden="true">
            <Icon name="pencil" />
            {w.typeHint}
          </p>
          {notes.map((note) => {
            const [before, afterwards] = note.split('\n');
            return (
              <p key={note}>
                {before}
                {afterwards !== undefined && <strong className="text-fg">{formatMessage(t.hpOf, { value: after, max: limits.maxHp })}</strong>}
                {afterwards}
              </p>
            );
          })}
        </div>
        {kind === 'damage' && dying && <Toggle checked={critical} onChange={setCritical} label={t.critical} size="sm" className="realm-surface min-h-12 px-4 text-left" />}
        <div className="flex flex-col items-center gap-2 pb-1">
          <Button variant="primary" className="w-full max-w-80" disabled={!possible} onClick={apply}>
            {possible ? formatMessage(kind === 'damage' ? w.takeDamage : kind === 'heal' ? w.takeHeal : w.takeTemp, { amount: value }) : w.enter}
          </Button>
          {kind === 'temp' && state.tempHp > 0 && (
            <Button
              onClick={() => {
                onChange(setTempHp(state, 0));
                onClose();
              }}
            >
              {w.clearTemp}
            </Button>
          )}
          <button type="button" className="realm-details-link min-h-11 text-xs" aria-haspopup="dialog" onClick={() => setAbout(true)}>
            {w.about}
          </button>
        </div>
      </div>
      <DetailDrawer open={about} title={t.hitPoints} onClose={closeAbout} closeLabel={dictionary.ui.close}>
        <div className="space-y-3">
          <StatFacts
            rows={[
              [info.current, String(hp)],
              [info.maximum, String(limits.maxHp)],
              [t.tempHp, String(state.tempHp)],
              ...limits.hitDice.map((group): [string, string] => [`${info.hitDice} (${localDice(`d${group.die}`, dictionary.characters.rolls)})`, `${group.count - spentHitDice(state, group.die)} / ${group.count}`]),
            ]}
          />
          <p className="text-sm text-fg-secondary">{info.hp}</p>
          <p className="text-sm text-fg-secondary">{info.temp}</p>
        </div>
      </DetailDrawer>
    </Dialog>
  );
}
