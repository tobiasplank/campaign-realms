/**
 * Actions in a running encounter (phase P6c, E5): the panel to act (actor,
 * action, targets, advantage), results on the target cards and the log.
 * Players use everything their sheet offers: weapons and spells (slots are
 * spent in the owner's play state as on the sheet). Monsters use their stat
 * block's attacks, save actions and Multiattack. The actor's browser rolls
 * attack and damage together; DM roles resolve attacks against the armor
 * class (automatically when it is known), roll monster saves and may
 * override or take back any result. Players never see a monster's armor
 * class or save values: they only learn the outcome.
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
import { castOptions, castWith, type CastOption } from '../../lib/play/spellbook';
import type { SpellAction } from '../../lib/encounters/actions';
import type { OutgoingEvent } from '../../lib/encounters/client';
import { actionKind, parseDamage, type AttackEvent, type AttackMode, type AttackOption, type AttackOutcome, type RolledDice } from '../../lib/encounters/events';
import type { AttackRecord, Combatant, EncounterState } from '../../lib/encounters/state';
import type { OwnPlay } from './CharacterLink';

const LOG_SIZE = 12;

/** Rolls a formula into the shape events carry */
function rolled(formula: string, critical = false): RolledDice | null {
  const parsed = parseDamage(formula);
  if (!parsed) return null;
  const result = rollFormula(parsed, cryptoRng, critical);
  return { formula, dice: result.dice.map((die) => die.value), mod: result.modifier };
}

/** Rolls an attack and its damage (dice doubled on a natural 20) */
export function rollAttack(attacker: string, target: string, option: AttackOption, mode: AttackMode, extra: { level?: number; conc?: true } = {}): AttackEvent {
  const d20 = rollD20(option.toHit, mode);
  return {
    t: 'attack',
    pid: attacker,
    target,
    name: option.name,
    mode,
    dice: d20.rolls,
    mod: option.toHit,
    damage: option.damage ? rolled(option.damage, d20.natural === 20) : null,
    ...extra,
  };
}

/** The events of one action against its targets: an attack roll per target, one save action or one effect */
export function actionEvents(actor: string, option: AttackOption, targets: readonly string[], mode: AttackMode, level?: number): OutgoingEvent[] {
  const extra = { ...(level ? { level } : {}), ...(option.concentration ? { conc: true as const } : {}) };
  const kind = actionKind(option);
  if (kind === 'attack') return targets.map((target, index) => ({ scope: 'all' as const, event: rollAttack(actor, target, option, mode, index === 0 ? extra : { ...(level ? { level } : {}) }) }));
  if (kind === 'save' && option.save) {
    return [
      {
        scope: 'all',
        event: {
          t: 'saveact',
          pid: actor,
          targets: [...targets],
          name: option.name,
          ability: option.save.ability,
          dc: option.save.dc,
          half: option.save.half,
          damage: option.damage ? rolled(option.damage) : null,
          ...(option.condition ? { condition: option.condition } : {}),
          ...extra,
        },
      },
    ];
  }
  const heal = option.heal ? rolled(option.heal) : null;
  const damage = !heal && option.damage ? rolled(option.damage) : null;
  return [{ scope: 'all', event: { t: 'effect', pid: actor, targets: heal || damage ? [...targets] : [], name: option.name, ...(heal ? { heal } : {}), ...(damage ? { damage } : {}), ...extra } }];
}

/** Opposing sides: the players' side against the enemies; neutral against everyone */
const opposes = (actor: Combatant, other: Combatant) =>
  actor.side === 'neutral' || other.side === 'neutral'
    ? actor.pid !== other.pid
    : (actor.side === 'enemies') !== (other.side === 'enemies');

type Choice = { from: 'option' | 'spell'; index: number } | { from: 'custom' };

interface ActionPanelProps {
  dictionary: TranslationDictionary;
  state: EncounterState;
  isDm: boolean;
  /** Combatants the reader may act with */
  canAttackWith: (item: Combatant) => boolean;
  /** Weapon attacks of player characters from their sheets, by character id */
  pcAttacks: ReadonlyMap<string, AttackOption[]>;
  /** Spells of player characters from their sheets, by character id */
  pcSpells: ReadonlyMap<string, SpellAction[]>;
  /** Play states of the reader's own characters (spell slots) */
  ownPlay: ReadonlyMap<string, OwnPlay>;
  busy: boolean;
  /** Sends the events; resolves to whether they were stored */
  onSend: (events: OutgoingEvent[]) => Promise<boolean>;
}

export function AttackPanel({ dictionary, state, isDm, canAttackWith, pcAttacks, pcSpells, ownPlay, busy, onSend }: ActionPanelProps) {
  const t = dictionary.encounters.attack;
  const play = dictionary.characters.play;
  const card = dictionary.characters.spellbook.card;
  const abilities = dictionary.rules.abilities;
  const actors = state.combatants.filter(canAttackWith);
  const preferred = actors.find((item) => item.pid === state.turn) ?? actors[0];
  const [actorPid, setActorPid] = useState(preferred?.pid ?? '');
  const [choice, setChoice] = useState<Choice | null>(null);
  const [chosenTargets, setChosenTargets] = useState<string[] | null>(null);
  const [mode, setMode] = useState<AttackMode>('normal');
  const [castIndex, setCastIndex] = useState('0');
  const [queue, setQueue] = useState<{ steps: string[]; step: number } | null>(null);
  const [customName, setCustomName] = useState('');
  const [customHit, setCustomHit] = useState(3);
  const [customDamage, setCustomDamage] = useState('1d6');

  // Follow the turn while the reader hasn't picked someone else
  useEffect(() => {
    if (preferred && !actors.some((item) => item.pid === actorPid)) setActorPid(preferred.pid);
  }, [preferred, actors, actorPid]);
  useEffect(() => {
    if (state.turn && actors.some((item) => item.pid === state.turn)) setActorPid(state.turn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.turn]);

  const actor = state.combatants.find((item) => item.pid === actorPid);
  const options = useMemo(() => (actor ? (actor.characterId ? (pcAttacks.get(actor.characterId) ?? []) : actor.attacks) : []), [actor, pcAttacks]);
  const ownState = actor?.characterId ? ownPlay.get(actor.characterId) : undefined;
  // Spells are cast by the owner, whose browser spends the slot
  const spells = useMemo(() => (actor?.characterId && ownState ? (pcSpells.get(actor.characterId) ?? []) : []), [actor, ownState, pcSpells]);

  useEffect(() => {
    setChoice(options.length > 0 ? { from: 'option', index: 0 } : spells.length > 0 ? { from: 'spell', index: 0 } : { from: 'custom' });
    setQueue(null);
    setChosenTargets(null);
  }, [actorPid, options.length, spells.length]);

  if (actors.length === 0 || !actor || !choice) return null;

  const spell = choice.from === 'spell' ? spells[choice.index] : undefined;
  const casts: CastOption[] = spell && ownState ? castOptions(spell.entry, ownState.state, ownState.limits) : [];
  const cast = casts[Number(castIndex)] ?? casts[0];
  const castLevel = spell ? (spell.entry.level === 0 ? 0 : (cast?.level ?? spell.entry.level)) : 0;
  const customFormula = customDamage.trim() === '' ? null : customDamage.trim();
  const customValid = customName.trim() !== '' && (customFormula === null || parseDamage(customFormula) !== null);
  const queued = queue ? options.find((item) => item.name === queue.steps[queue.step]) : undefined;
  const option: AttackOption | null = queued
    ? queued
    : choice.from === 'option'
      ? (options[choice.index] ?? null)
      : choice.from === 'spell'
        ? spell && (spell.entry.level === 0 || cast)
          ? spell.at(castLevel)
          : null
        : customValid
          ? { name: customName.trim(), toHit: customHit, damage: customFormula }
          : null;
  const kind = option ? actionKind(option) : 'attack';
  const heals = !!option?.heal;
  const needsTargets = kind !== 'effect' || heals || !!option?.damage;

  // Default targets: one opponent; healing goes to the actor
  const others = state.combatants.filter((item) => item.pid !== actor.pid);
  const pool = heals ? state.combatants : kind === 'effect' && !option?.damage ? state.combatants : others;
  const fallback = heals ? [actor.pid] : (() => {
    const foe = others.find((item) => opposes(actor, item) && item.health !== 'defeated') ?? others[0];
    return foe ? [foe.pid] : [];
  })();
  const targets = (chosenTargets ?? fallback).filter((pid) => pool.some((item) => item.pid === pid));
  const toggleTarget = (pid: string) => setChosenTargets(targets.includes(pid) ? targets.filter((other) => other !== pid) : [...targets, pid]);
  const opponents = pool.filter((item) => opposes(actor, item));

  const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));
  const summary = (item: AttackOption): string => {
    const kindOf = actionKind(item);
    if (kindOf === 'attack') return item.damage ? `${signed(item.toHit)} · ${item.damage}` : signed(item.toHit);
    if (kindOf === 'save' && item.save) {
      const save = formatMessage(t.saveDc, { ability: abilities[item.save.ability], dc: item.save.dc });
      return [save, item.damage, item.save.half ? t.halfOnSuccess : null].filter(Boolean).join(' · ');
    }
    if (item.heal) return formatMessage(t.heals, { dice: item.heal });
    return item.damage ? formatMessage(t.autoDamage, { dice: item.damage }) : t.noRoll;
  };
  const castLabel = (entry: CastOption): string => {
    const left = 'left' in entry ? formatMessage(card.optionLeft, { left: entry.left }) : null;
    const label = entry.kind === 'slot' ? formatMessage(card.optionSlot, { level: entry.level }) : entry.kind === 'pact' ? formatMessage(card.optionPact, { level: entry.level }) : card.optionFree;
    return left ? `${label} · ${left}` : label;
  };

  const act = async () => {
    if (!option || (needsTargets && targets.length === 0)) return;
    const limited = resourceOf(option);
    const events = actionEvents(actor.pid, option, needsTargets ? targets : [], kind === 'attack' ? mode : 'normal', spell && castLevel > 0 ? castLevel : undefined);
    // A limited stat block action (Recharge, X/Day) spends its use with it
    if (limited) events.push({ scope: 'gm', event: { t: 'use', pid: actor.pid, key: limited.key, delta: 1 } });
    const stored = await onSend(events);
    if (!stored) return;
    // The owner's browser spends the slot as on the sheet
    if (spell && cast && ownState) ownState.update(castWith(ownState.state, ownState.limits, cast));
    if (queue) setQueue(queue.step + 1 < queue.steps.length ? { ...queue, step: queue.step + 1 } : null);
  };

  /** The limited ability behind a stat block action (Fire Breath with Recharge, Spellcasting X/Day) */
  const resourceOf = (item: AttackOption) => (isDm && !actor.characterId ? actor.resources.find((resource) => resource.name && resource.name === item.name) : undefined);
  const spent = (item: AttackOption) => {
    const resource = resourceOf(item);
    return !!resource && resource.spent >= resource.max;
  };
  const chip = (key: string, label: string, pressed: boolean, onClick: () => void, disabled = false, title?: string) => (
    <button key={key} type="button" className="realm-filter-chip" aria-pressed={pressed} disabled={disabled || !!queue} title={title} onClick={onClick}>
      {label}
    </button>
  );
  const pick = (next: Choice) => {
    setChoice(next);
    setChosenTargets(null);
    setCastIndex('0');
  };

  return (
    <div className="space-y-3 rounded-lg border border-line-subtle bg-surface-sunken p-3" role="group" aria-label={t.title}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm font-semibold text-fg">{t.title}</p>
        {actors.length > 1 && (
          <SelectField label={t.attacker} value={actorPid} options={actors.map((item) => ({ value: item.pid, label: item.name }))} onChange={setActorPid} className="w-56" />
        )}
      </div>

      <div className="space-y-2">
        {options.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t.actions}>
            {options.map((item, index) => chip(`o${index}`, item.name, !queue && choice.from === 'option' && choice.index === index, () => pick({ from: 'option', index }), spent(item), spent(item) ? t.spentUse : summary(item)))}
            {actor.multi.length > 1 && (
              <Button
                size="sm"
                variant="secondary"
                icon="swords"
                disabled={busy || !!queue}
                onClick={() => {
                  // Each step attacks one target; it stays for the next step
                  setChosenTargets(targets.length > 0 ? [targets[0]] : null);
                  setQueue({ steps: actor.multi, step: 0 });
                }}
              >
                {formatMessage(t.multiattack, { count: actor.multi.length })}
              </Button>
            )}
          </div>
        )}
        {spells.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t.spells}>
            {spells.map((item, index) => {
              const none = item.entry.level > 0 && ownState !== undefined && castOptions(item.entry, ownState.state, ownState.limits).length === 0;
              const label = item.entry.level === 0 ? item.name : formatMessage(t.spellLevel, { name: item.name, level: item.entry.level });
              return chip(`s${index}`, label, !queue && choice.from === 'spell' && choice.index === index, () => pick({ from: 'spell', index }), none, none ? t.noSlots : undefined);
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">{chip('custom', t.custom, !queue && choice.from === 'custom', () => pick({ from: 'custom' }))}</div>
      </div>

      {queue && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-line-accent bg-surface px-3 py-2 text-xs">
          <span className="font-semibold text-fg">{formatMessage(t.multiStep, { step: queue.step + 1, count: queue.steps.length })}</span>
          <ol className="flex flex-wrap gap-1.5">
            {queue.steps.map((name, index) => (
              <li key={index} className={index === queue.step ? 'font-semibold text-accent' : index < queue.step ? 'text-fg-faint line-through' : 'text-fg-muted'}>
                {name}
              </li>
            ))}
          </ol>
          <Button size="sm" variant="ghost" onClick={() => setQueue(null)}>
            {t.multiStop}
          </Button>
        </div>
      )}

      {option && <p className="text-xs text-fg-secondary">{summary(option)}</p>}

      {choice.from === 'custom' && !queue && (
        <div className="grid items-end gap-3 sm:grid-cols-3">
          <TextField label={t.customName} value={customName} onChange={setCustomName} maxLength={80} />
          <NumberStepper value={customHit} min={-10} max={30} onChange={setCustomHit} label={t.toHit} decreaseLabel={t.less} increaseLabel={t.more} format={signed} />
          <TextField label={t.damageFormula} value={customDamage} onChange={setCustomDamage} maxLength={40} placeholder={`1${dictionary.characters.rolls.dieSymbol}8+3`} hint={isDm ? undefined : t.damageHint} />
        </div>
      )}

      {spell && spell.entry.level > 0 && casts.length > 0 && (
        <SelectField label={t.castWith} value={String(Math.min(Number(castIndex), casts.length - 1))} options={casts.map((entry, index) => ({ value: String(index), label: castLabel(entry) }))} onChange={setCastIndex} className="max-w-sm" />
      )}

      {needsTargets && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-fg">{kind === 'attack' ? t.targetsEach : t.targets}</span>
            {opponents.length > 1 && (
              <Button size="sm" variant="ghost" onClick={() => setChosenTargets(opponents.filter((item) => item.health !== 'defeated').map((item) => item.pid))}>
                {t.allOpponents}
              </Button>
            )}
            {targets.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setChosenTargets([])}>
                {t.clearTargets}
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.targets}>
            {pool.map((item) => (
              <button key={item.pid} type="button" className="realm-filter-chip" data-camp={item.side === 'enemies' ? 'foe' : item.side === 'neutral' ? 'neutral' : 'friend'} aria-pressed={targets.includes(item.pid)} onClick={() => toggleTarget(item.pid)}>
                {item.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {kind === 'attack' && (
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
        )}
        <Button variant="primary" icon={heals ? 'heart' : spell ? 'wand' : 'swords'} disabled={!option || (needsTargets && targets.length === 0) || busy || (!!option && spent(option))} onClick={() => void act()}>
          {kind === 'attack' ? (targets.length > 1 ? formatMessage(t.rollEach, { count: targets.length }) : t.roll) : spell ? t.cast : t.use}
        </Button>
      </div>
    </div>
  );
}

/** Short result of a record for the target card: "Hit 7", "Miss", "Save failed, 12", "Healed 6" */
export function resultText(record: AttackRecord, dictionary: TranslationDictionary): string {
  const t = dictionary.encounters.attack;
  if (record.outcome === 'void') return t.result.void;
  if (record.kind === 'effect') {
    if (record.outcome === 'pending') return t.result.pending;
    if (record.heals) return formatMessage(t.result.healed, { amount: record.applied });
    return record.damage > 0 ? formatMessage(t.result.damage, { amount: record.applied }) : formatMessage(t.result.affected, { name: record.name });
  }
  if (record.kind === 'save') {
    if (record.save?.total === null && record.outcome === 'pending') return t.result.saveOwed;
    const failed = record.save && record.save.total !== null ? record.save.total < record.save.dc : record.outcome === 'hit';
    const head = failed ? t.result.saveFailed : t.result.saveMade;
    return record.applied > 0 ? formatMessage(t.result.withAmount, { head, amount: record.applied }) : head;
  }
  if (record.outcome === 'pending') return t.result.pending;
  if (record.outcome === 'miss') return t.outcomes.miss;
  if (record.outcome === 'none') return t.outcomes.none;
  return formatMessage(record.critical ? t.result.critical : t.result.hit, { amount: record.applied });
}

interface ResultChipsProps {
  dictionary: TranslationDictionary;
  records: readonly AttackRecord[];
  isDm: boolean;
  busy: boolean;
  name: (pid: string) => string;
  onResolve: (record: AttackRecord, outcome: AttackOutcome) => void;
}

/** Results of this turn on a target's card; DM roles adjust them (Half, No effect, Undo) */
export function ResultChips({ dictionary, records, isDm, busy, name, onResolve }: ResultChipsProps) {
  const t = dictionary.encounters.attack;
  if (records.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={t.results}>
      {records.map((record) => {
        const failedSave = record.kind === 'save' && record.save?.total !== null && record.save !== undefined && record.save.total! < record.save.dc;
        const tone = record.outcome === 'void' || record.outcome === 'miss' || record.outcome === 'none' ? 'border-line-subtle text-fg-muted' : record.heals ? 'border-success-line text-success' : record.outcome === 'pending' ? 'border-line text-fg-secondary' : 'border-danger-line text-danger';
        const adjustable = isDm && record.outcome !== 'pending' && record.outcome !== 'void';
        return (
          <li key={`${record.seq}:${record.target}`} className={`flex flex-wrap items-center gap-1 rounded-full border bg-surface px-2.5 py-0.5 text-2xs ${tone}`}>
            <span title={`${name(record.pid)}: ${record.name}`}>
              <span className="text-fg-muted">{record.name}</span> {resultText(record, dictionary)}
            </span>
            {adjustable && !record.heals && record.damage > 0 && (record.outcome === 'hit' || failedSave) && (
              <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'half')}>
                {t.outcomes.half}
              </button>
            )}
            {adjustable && !record.heals && record.applied > 0 && (
              <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'none')}>
                {t.outcomes.none}
              </button>
            )}
            {adjustable && (
              <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'void')}>
                {t.undo}
              </button>
            )}
            {isDm && record.kind === 'effect' && record.outcome === 'pending' && (
              <>
                <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'hit')}>
                  {t.applyEffect}
                </button>
                <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'none')}>
                  {t.outcomes.none}
                </button>
              </>
            )}
          </li>
        );
      })}
    </ul>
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

/** The recent actions, collapsed by default */
export function AttackLog({ dictionary, state, isDm, busy, onResolve }: AttackLogProps) {
  const t = dictionary.encounters.attack;
  const recent = state.attacks.slice(-LOG_SIZE).reverse();
  if (recent.length === 0) return null;
  const name = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name ?? dictionary.cockpitChat.encounter.someone;
  return (
    <details className="group rounded-lg border border-line-subtle bg-surface">
      <summary className="cursor-pointer px-3 py-2 text-2xs font-semibold uppercase tracking-wider text-fg-muted">{formatMessage(t.logCount, { count: state.attacks.length })}</summary>
      <ol className="space-y-1.5 px-3 pb-3">
        {recent.map((record) => (
          <li key={`${record.seq}:${record.target}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-line-subtle bg-surface px-3 py-1.5 text-xs">
            <span className="min-w-0 flex-1 text-fg-secondary">{attackLine(record, name, dictionary)}</span>
            {isDm && record.kind === 'attack' && (
              <span className="flex flex-wrap gap-1">
                {(['hit', 'miss', 'half', 'none', 'void'] as const).map((outcome) => (
                  <Button
                    key={outcome}
                    size="sm"
                    variant={record.outcome === outcome ? 'primary' : 'ghost'}
                    disabled={busy || record.outcome === outcome || (outcome === 'half' && record.damage === 0)}
                    onClick={() => onResolve(record, outcome)}
                  >
                    {outcome === 'void' ? t.undo : t.outcomes[outcome]}
                  </Button>
                ))}
              </span>
            )}
            {isDm && record.kind === 'effect' && record.outcome === 'pending' && (
              <span className="flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => onResolve(record, 'hit')}>
                  {t.applyEffect}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => onResolve(record, 'none')}>
                  {t.outcomes.none}
                </Button>
              </span>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}

/** One line per action, for the log */
export function attackLine(record: AttackRecord, name: (pid: string) => string, dictionary: TranslationDictionary): string {
  const t = dictionary.encounters.attack;
  if (record.kind !== 'attack') return formatMessage(t.lineAction, { actor: name(record.pid), target: name(record.target), action: record.name, result: resultText(record, dictionary) });
  const head = formatMessage(record.critical ? t.lineCritical : t.line, { attacker: name(record.pid), target: name(record.target), attack: record.name, total: record.total });
  if (record.outcome === 'pending') return `${head} ${t.pending}`;
  if (record.outcome === 'void') return `${head} ${t.result.void}.`;
  const result = record.outcome === 'miss' || record.outcome === 'none' ? t.outcomes[record.outcome] : formatMessage(t.withDamage, { outcome: t.outcomes[record.outcome], amount: record.applied });
  return `${head} ${result}.`;
}
