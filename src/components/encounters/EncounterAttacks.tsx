/**
 * Attacks in a running encounter (phase P6c): the panel to attack (attacker,
 * attack, target, advantage) and the log of recent attacks. The attacker's
 * browser rolls the attack and its damage together; DM roles resolve it
 * against the target's armor class (automatically when it is known) and may
 * override any outcome. Players never see a monster's armor class: they
 * only learn hit or miss.
 */
import { useEffect, useMemo, useState } from 'react';
import Button from '../base/Button';
import NumberStepper from '../base/NumberStepper';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { cryptoRng, rollD20, rollFormula } from '../../lib/play/dice';
import { parseDamage, type AttackEvent, type AttackMode, type AttackOption, type AttackOutcome } from '../../lib/encounters/events';
import type { AttackRecord, Combatant, EncounterState } from '../../lib/encounters/state';

const CUSTOM = '__custom';
const LOG_SIZE = 8;

/** Rolls an attack and its damage (dice doubled on a natural 20) */
export function rollAttack(attacker: string, target: string, option: AttackOption, mode: AttackMode): AttackEvent {
  const d20 = rollD20(option.toHit, mode);
  const formula = option.damage ? parseDamage(option.damage) : null;
  const damage = formula ? rollFormula(formula, cryptoRng, d20.natural === 20) : null;
  return {
    t: 'attack',
    pid: attacker,
    target,
    name: option.name,
    mode,
    dice: d20.rolls,
    mod: option.toHit,
    damage: damage && option.damage ? { formula: option.damage, dice: damage.dice.map((die) => die.value), mod: damage.modifier } : null,
  };
}

interface AttackPanelProps {
  dictionary: TranslationDictionary;
  state: EncounterState;
  isDm: boolean;
  /** Combatants the reader may attack with */
  canAttackWith: (item: Combatant) => boolean;
  /** Attacks of player characters from their sheets, by character id */
  pcAttacks: ReadonlyMap<string, AttackOption[]>;
  busy: boolean;
  onAttack: (event: AttackEvent) => void;
}

export function AttackPanel({ dictionary, state, isDm, canAttackWith, pcAttacks, busy, onAttack }: AttackPanelProps) {
  const t = dictionary.encounters.attack;
  const play = dictionary.characters.play;
  const attackers = state.combatants.filter(canAttackWith);
  const preferred = attackers.find((item) => item.pid === state.turn) ?? attackers[0];
  const [attacker, setAttacker] = useState(preferred?.pid ?? '');
  const [choice, setChoice] = useState('');
  const [target, setTarget] = useState('');
  const [mode, setMode] = useState<AttackMode>('normal');
  const [customName, setCustomName] = useState('');
  const [customHit, setCustomHit] = useState(3);
  const [customDamage, setCustomDamage] = useState('1d6');

  // Follow the turn while the reader hasn't picked someone else
  useEffect(() => {
    if (preferred && !attackers.some((item) => item.pid === attacker)) setAttacker(preferred.pid);
  }, [preferred, attackers, attacker]);
  useEffect(() => {
    if (state.turn && attackers.some((item) => item.pid === state.turn)) setAttacker(state.turn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.turn]);

  const current = state.combatants.find((item) => item.pid === attacker);
  const options = useMemo(() => (current ? (current.characterId ? (pcAttacks.get(current.characterId) ?? []) : current.attacks) : []), [current, pcAttacks]);
  useEffect(() => setChoice(options.length > 0 ? '0' : CUSTOM), [options]);

  const targets = state.combatants.filter((item) => item.pid !== attacker);
  const defaultTarget = targets.find((item) => current && item.side !== current.side && (current.side === 'players' || current.side === 'allies' ? item.side === 'enemies' : item.side === 'players' || item.side === 'allies'));
  const targetPid = targets.some((item) => item.pid === target) ? target : (defaultTarget?.pid ?? targets[0]?.pid ?? '');

  if (attackers.length === 0 || !current) return null;
  const customFormula = customDamage.trim() === '' ? null : customDamage.trim();
  const customValid = customName.trim() !== '' && (customFormula === null || parseDamage(customFormula) !== null);
  const option: AttackOption | null = choice === CUSTOM ? (customValid ? { name: customName.trim(), toHit: customHit, damage: customFormula } : null) : (options[Number(choice)] ?? null);
  const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));
  const optionLabel = (item: AttackOption) => `${item.name} (${signed(item.toHit)}${item.damage ? `, ${item.damage}` : ''})`;

  return (
    <div className="space-y-3 rounded-lg border border-line-subtle bg-surface-sunken p-3" role="group" aria-label={t.title}>
      <p className="text-sm font-semibold text-fg">{t.title}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField label={t.attacker} value={attacker} options={attackers.map((item) => ({ value: item.pid, label: item.name }))} onChange={setAttacker} />
        <SelectField
          label={t.attack}
          value={choice}
          options={[...options.map((item, index) => ({ value: String(index), label: optionLabel(item) })), { value: CUSTOM, label: t.custom }]}
          onChange={setChoice}
        />
        <SelectField label={t.target} value={targetPid} options={targets.map((item) => ({ value: item.pid, label: item.name }))} onChange={setTarget} />
      </div>
      {choice === CUSTOM && (
        <div className="grid items-end gap-3 sm:grid-cols-3">
          <TextField label={t.customName} value={customName} onChange={setCustomName} maxLength={80} />
          <NumberStepper value={customHit} min={-10} max={30} onChange={setCustomHit} label={t.toHit} decreaseLabel={t.less} increaseLabel={t.more} format={signed} />
          <TextField label={t.damageFormula} value={customDamage} onChange={setCustomDamage} maxLength={40} placeholder="1d8+3" hint={isDm ? undefined : t.damageHint} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl
          options={[
            { value: 'normal' as const, label: play.normal },
            { value: 'advantage' as const, label: play.advantage },
            { value: 'disadvantage' as const, label: play.disadvantage },
          ]}
          value={mode}
          onChange={setMode}
          label={t.mode}
        />
        <Button variant="primary" icon="swords" disabled={!option || !targetPid || busy} onClick={() => option && targetPid && onAttack(rollAttack(attacker, targetPid, option, mode))}>
          {t.roll}
        </Button>
      </div>
    </div>
  );
}

interface AttackLogProps {
  dictionary: TranslationDictionary;
  state: EncounterState;
  isDm: boolean;
  busy: boolean;
  /** DM roles: sets or replaces an outcome */
  onResolve: (record: AttackRecord, outcome: AttackOutcome) => void;
}

export function AttackLog({ dictionary, state, isDm, busy, onResolve }: AttackLogProps) {
  const t = dictionary.encounters.attack;
  const recent = state.attacks.slice(-LOG_SIZE).reverse();
  if (recent.length === 0) return null;
  const name = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name ?? dictionary.cockpitChat.encounter.someone;
  return (
    <section className="space-y-1.5" aria-label={t.log}>
      <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.log}</p>
      <ol className="space-y-1.5">
        {recent.map((record) => (
          <li key={record.seq} className="flex flex-wrap items-center gap-2 rounded-lg border border-line-subtle bg-surface px-3 py-1.5 text-xs">
            <span className="min-w-0 flex-1 text-fg-secondary">{attackLine(record, name, dictionary)}</span>
            {isDm && (
              <span className="flex flex-wrap gap-1">
                {(['hit', 'miss', 'half', 'none'] as const).map((outcome) => (
                  <Button
                    key={outcome}
                    size="sm"
                    variant={record.outcome === outcome ? 'primary' : 'ghost'}
                    disabled={busy || record.outcome === outcome || (outcome === 'half' && record.damage === 0)}
                    onClick={() => onResolve(record, outcome)}
                  >
                    {t.outcomes[outcome]}
                  </Button>
                ))}
              </span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** One line per attack, for the log and the cockpit */
export function attackLine(record: AttackRecord, name: (pid: string) => string, dictionary: TranslationDictionary): string {
  const t = dictionary.encounters.attack;
  const head = formatMessage(record.critical ? t.lineCritical : t.line, { attacker: name(record.pid), target: name(record.target), attack: record.name, total: record.total });
  if (record.outcome === 'pending') return `${head} ${t.pending}`;
  const result = record.outcome === 'miss' || record.outcome === 'none' ? t.outcomes[record.outcome] : formatMessage(t.withDamage, { outcome: t.outcomes[record.outcome], amount: record.applied });
  return `${head} ${result}.`;
}
