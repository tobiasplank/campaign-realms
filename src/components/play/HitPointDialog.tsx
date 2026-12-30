/**
 * The window for damage, healing and temporary hit points (redesign, stage
 * 6): one amount, what it does to the hit points before it counts, and one
 * button that names it; the rules open beside it. Characters (PlayPanel) and
 * companions (CompanionCard) open it with their own `pool`.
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
import type { HitPointChange, HitPointPool } from '../../lib/play/hitPointPool';
import { localDice } from '../../lib/play/dice';
import { PLAY_LIMITS } from '../../lib/play/state';
import { formatMessage } from '../../lib/ui/format';
import { StatFacts } from '../character/sheet/CoreStats';
import AmountStepper from './AmountStepper';
import HitPointBar from './HitPointBar';

export default function HitPointDialog({
  kind: first,
  pool,
  title,
  hitDice = [],
  onClose,
  dictionary,
}: {
  kind: HitPointChange;
  pool: HitPointPool;
  /** Whose hit points, where they are not the character's */
  title?: string;
  /** Beside the rules */
  hitDice?: readonly { die: number; count: number; left: number }[];
  onClose: () => void;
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
  const { hp, temp, max, dying } = pool;
  const value = amount ?? 0;
  const next = pool.after(kind, value, critical);
  const after = next ?? { hp, temp };
  const result = formatMessage(t.hpOf, { value: after.hp, max });
  const absorbed = temp - after.temp;

  const apply = () => {
    if (!next) return;
    next.apply();
    onClose();
  };
  const notes = [
    kind === 'damage' && absorbed > 0 && formatMessage(value > absorbed ? w.tempFirst : w.tempOnly, { temp: absorbed, own: value - absorbed }),
    kind === 'temp' && (value > 0 && value <= temp ? formatMessage(t.tempKept, { amount: temp }) : w.tempHint),
    kind !== 'temp' && (dying && kind === 'damage' ? w.dyingHint : formatMessage(kind === 'heal' && temp > 0 ? w.afterWithTemp : w.after, { result: '\n' })),
  ].filter((note) => note !== false);

  return (
    <Dialog open title={title ?? t.hitPoints} onClose={onClose} closeLabel={dictionary.ui.close} size="sm">
      <div className="space-y-4 text-center">
        <HitPointBar hp={after.hp} max={max} temp={after.temp} before={hp} tempValue={`+${after.temp}`}>
          {result}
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
                {afterwards !== undefined && <strong className="text-fg">{result}</strong>}
                {afterwards}
              </p>
            );
          })}
        </div>
        {kind === 'damage' && dying && <Toggle checked={critical} onChange={setCritical} label={t.critical} size="sm" className="realm-surface min-h-12 px-4 text-left" />}
        <div className="flex flex-col items-center gap-2 pb-1">
          <Button variant="primary" className="w-full max-w-80" disabled={!next} onClick={apply}>
            {next ? formatMessage(kind === 'damage' ? w.takeDamage : kind === 'heal' ? w.takeHeal : w.takeTemp, { amount: value }) : w.enter}
          </Button>
          {kind === 'temp' && temp > 0 && (
            <Button
              onClick={() => {
                pool.clearTemp();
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
              [info.maximum, String(max)],
              [t.tempHp, String(temp)],
              ...hitDice.map(({ die, count, left }): [string, string] => [`${info.hitDice} (${localDice(`d${die}`, dictionary.characters.rolls)})`, `${left} / ${count}`]),
            ]}
          />
          <p className="text-sm text-fg-secondary">{info.hp}</p>
          <p className="text-sm text-fg-secondary">{info.temp}</p>
        </div>
      </DetailDrawer>
    </Dialog>
  );
}
