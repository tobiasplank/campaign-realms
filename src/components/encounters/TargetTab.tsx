/**
 * The target tab of the action panel (phase E5, G2; split from
 * EncounterAttacks.tsx): the chosen action, how it is cast, whom it is aimed
 * at and the button that takes it. In a fight with factions the targets stand
 * by how they stand to the actor, and an attack on an ally asks first (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import { later } from '../base/Later';
import NumberStepper from '../base/NumberStepper';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightField';
import '../../i18n/parts/terms';
import '../../i18n/parts/sheetInfo';
import type { SpellAction } from '../../lib/encounters/spellActions';
import { actionKind, type AttackMode, type AttackOption } from '../../lib/encounters/events';
import { opposes, relationBetween, type Combatant, type EncounterState } from '../../lib/encounters/state';
import type { CastOption } from '../../lib/play/spellbook';
import type { ActAction } from '../../lib/play/standardActions';
import type { Say } from '../../lib/ui/address';
import { plainTerm, termText } from '../../lib/terms/terms';
import { formatMessage } from '../../lib/ui/format';
import { actionTexts } from './actionTexts';
import { ACT_ICONS } from './logSymbols';
import TargetPicker, { type TargetNote } from './TargetPicker';
import type { CharacterPicture } from './useCharacterPortraits';

const FactionTargets = later(() => import('./FactionTargets'), { spinner: true });

/** Several attacks in a row: a stat block's Multiattack (fixed steps) or the Attack action of Extra Attack (`free`: any weapon per step) */
export interface AttackQueue {
  steps: string[];
  step: number;
  free?: true;
}

interface TargetTabProps {
  dictionary: TranslationDictionary;
  state: EncounterState;
  isDm: boolean;
  portraits: ReadonlyMap<string, CharacterPicture>;
  busy: boolean;
  actor: Combatant;
  say: Say;
  /** Name of the chosen action */
  chosenLabel: string | null;
  option: AttackOption | null;
  /** A standard action; only Help names a creature */
  acting: ActAction | null;
  spell: SpellAction | undefined;
  /** Opens the spell's details; on phones the way to them, since a tap on its card leads here */
  onSpellDetails: (spell: SpellAction) => void;
  /** Ways to cast the spell; the chosen one's place among them */
  casts: CastOption[];
  castIndex: string;
  onCastIndex: (index: string) => void;
  /** A pool feature: the points taken of those left */
  poolPoints: { value: number; left: number } | null;
  onPoolPoints: (points: number) => void;
  queue: AttackQueue | null;
  onStopQueue: () => void;
  needsTargets: boolean;
  /** Targets may be named but aren't needed (a spell without a roll) */
  mayTarget: boolean;
  /** A campaign spell whose text names no numbers */
  unread: boolean;
  /** What else the attack may add (Sneak Attack) */
  extra: ReactNode;
  pool: Combatant[];
  targets: string[];
  lastTarget: string | null;
  onTargets: (pids: string[]) => void;
  mode: AttackMode;
  onMode: (mode: AttackMode) => void;
  /** Its limited uses are spent */
  spent: boolean;
  onAct: () => void;
  /** A player outside the own turn: the action can be kept for it (`onKeep`) or, where it is not a Bonus Action, readied */
  waiting: { ready: boolean; onKeep: (() => void) | null } | null;
  /** In a pursuit: how far a target is for the chosen action */
  distance?: (from: string, to: string, option: AttackOption | null) => TargetNote | null;
}

export default function TargetTab({ dictionary, state, isDm, portraits, busy, actor, chosenLabel, option, acting, spell, onSpellDetails, casts, castIndex, onCastIndex, poolPoints, onPoolPoints, queue, onStopQueue, needsTargets, mayTarget, unread, extra, pool, targets, lastTarget, onTargets, mode, onMode, spent, onAct, waiting, distance, say }: TargetTabProps) {
  const t = dictionary.encounters.attack;
  const f = dictionary.encounters.factions;
  const field = dictionary.fightField;
  const play = dictionary.characters.play;
  const { masteryName, summary, castLabel } = actionTexts(dictionary);
  const kind = option ? actionKind(option) : 'attack';
  const heals = !!option?.heal;
  const opponents = pool.filter((item) => opposes(state, actor, item));
  // The points of a pool go to one creature at a time
  const toggleTarget = (pid: string) => onTargets(poolPoints && !targets.includes(pid) ? [pid] : targets.includes(pid) ? targets.filter((other) => other !== pid) : [...targets, pid]);
  const nameOf = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name ?? '';

  /** Allies an attack is aimed at: only fights with factions say who is allied */
  const allies =
    state.factions.length > 0 && !acting && !!option && !heals && (kind !== 'effect' || !!option.damage) ? pool.filter((item) => targets.includes(item.pid) && relationBetween(state, actor, item) === 'allied') : [];
  const [asking, setAsking] = useState(false);
  const aimed = allies.map((item) => item.pid).join(',');
  useEffect(() => setAsking(false), [aimed, actor.pid, chosenLabel]);
  // The question takes the button's place, so the keyboard goes on from there
  const question = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (asking) question.current?.focus();
  }, [asking]);
  const noteOf = distance && ((item: Combatant) => distance(actor.pid, item.pid, option));
  const take = () => (allies.length > 0 ? setAsking(true) : onAct());

  return (
    <>
      {chosenLabel && (
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-serif text-base font-semibold text-heading">{chosenLabel}</span>
          {option && <span className="text-xs text-fg-secondary">{summary(option)}</span>}
          {spell && (
            <button type="button" className="realm-details-link" aria-haspopup="dialog" aria-label={formatMessage(dictionary.sheetInfo.details, { name: spell.name })} onClick={() => onSpellDetails(spell)}>
              {dictionary.ui.details}
            </button>
          )}
        </p>
      )}
      {acting && <p className="text-sm text-fg-secondary">{dictionary.characters.sheet.actions[acting].summary}</p>}
      {queue && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-line-accent bg-surface px-3 py-2 text-xs">
          <span className="font-semibold text-fg">{formatMessage(queue.free ? t.attackStep : t.multiStep, { step: queue.step + 1, count: queue.steps.length })}</span>
          <ol className="flex flex-wrap gap-1.5">
            {queue.steps.map((name, index) => (
              <li key={index} className={index === queue.step ? 'font-semibold text-accent' : index < queue.step ? 'text-fg-faint line-through' : 'text-fg-muted'}>
                {!queue.free || index < queue.step ? name : index === queue.step ? (option?.name ?? name) : formatMessage(t.attackNumber, { number: index + 1 })}
              </li>
            ))}
          </ol>
          <Button size="sm" variant="ghost" onClick={() => onStopQueue()}>
            {t.multiStop}
          </Button>
        </div>
      )}


      {option?.mastery && (
        <p className="rounded-md border border-line-subtle bg-surface px-3 py-2 text-xs text-fg-secondary">
          {formatMessage(t.masteryRule, { name: masteryName(option) ?? '', text: plainTerm(termText(option.mastery, dictionary)) })}
        </p>
      )}

      {spell && spell.entry.level > 0 && casts.length > 0 && (
        <SelectField label={t.castWith} value={String(Math.min(Number(castIndex), casts.length - 1))} options={casts.map((entry, index) => ({ value: String(index), label: castLabel(entry, spell) }))} onChange={onCastIndex} className="max-w-sm" />
      )}

      {poolPoints && poolPoints.left > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span aria-hidden="true" className="text-sm text-fg-secondary">{formatMessage(t.poolPoints, { left: poolPoints.left })}</span>
          <NumberStepper value={poolPoints.value} min={1} max={poolPoints.left} onChange={onPoolPoints} label={formatMessage(t.poolPoints, { left: poolPoints.left })} decreaseLabel={t.less} increaseLabel={t.more} />
        </div>
      )}

      {unread && <Alert tone="info">{isDm ? t.unread.dm : t.unread.player}</Alert>}

      {(needsTargets || mayTarget) && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-fg">{mayTarget ? t.targetsOptional : kind === 'attack' ? t.targetsEach : t.targets}</span>
            {opponents.length > 1 && (
              <Button size="sm" variant="ghost" onClick={() => onTargets(opponents.filter((item) => item.health !== 'defeated').map((item) => item.pid))}>
                {t.allOpponents}
              </Button>
            )}
            {lastTarget && !targets.includes(lastTarget) && (
              <Button size="sm" variant="ghost" icon="history" onClick={() => onTargets([...targets, lastTarget])}>
                {formatMessage(t.lastTarget, { name: nameOf(lastTarget) })}
              </Button>
            )}
            {targets.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => onTargets([])}>
                {t.clearTargets}
              </Button>
            )}
          </div>
          {state.factions.length > 0 ? (
            <FactionTargets dictionary={dictionary} state={state} actor={actor} pool={pool} chosen={targets} isDm={isDm} portraits={portraits} onToggle={toggleTarget} noteOf={noteOf} />
          ) : (
            <TargetPicker dictionary={dictionary} pool={pool} chosen={targets} isDm={isDm} portraits={portraits} label={t.targets} onToggle={toggleTarget} noteOf={noteOf} />
          )}
        </div>
      )}

      {extra}

      {asking && allies.length > 0 ? (
        <div ref={question} tabIndex={-1} role="alert">
        <Alert tone="warning">
          <span className="block font-semibold">
            {say(f.allyAsk[allies.length === 1 ? 'one' : 'many'], { names: allies.map((item) => item.pid), actor: actor.pid })}
          </span>
          <span className="block">{f.allyQuestion}</span>
          <span className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="danger" icon="swords" disabled={busy || spent} onClick={() => { setAsking(false); onAct(); }}>
              {f.attackAnyway}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onTargets(targets.filter((pid) => !allies.some((item) => item.pid === pid)))}>
              {f.otherTarget}
            </Button>
          </span>
        </Alert>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {kind === 'attack' && !acting && (
            <SegmentedControl
              options={[
                { value: 'normal' as const, label: play.normal },
                { value: 'advantage' as const, label: play.advantage },
                { value: 'disadvantage' as const, label: play.disadvantage },
              ]}
              value={mode}
              onChange={onMode}
              label={t.mode}
            />
          )}
          {needsTargets && targets.length === 0 && !waiting?.onKeep && <span className="text-xs text-fg-muted">{t.chooseTarget}</span>}
          {waiting?.onKeep && (
            <Button variant="primary" icon="hourglass" disabled={(!acting && !option) || spent} onClick={waiting.onKeep}>
              {field.note.keep}
            </Button>
          )}
          {(!waiting || waiting.ready) && (
            <Button
              variant={waiting?.onKeep ? 'secondary' : 'primary'}
              icon={acting ? ACT_ICONS[acting] : heals ? 'heart' : spell ? 'wand' : 'swords'}
              disabled={busy || (acting ? needsTargets && targets.length !== 1 : !option || (needsTargets && targets.length === 0) || spent)}
              onClick={take}
            >
              {waiting ? field.note.ready : acting ? t.takeAction : kind === 'attack' ? (targets.length > 1 ? formatMessage(t.rollEach, { count: targets.length }) : t.roll) : spell ? t.cast : t.use}
            </Button>
          )}
          {waiting?.ready && <span className="text-xs text-fg-secondary">{field.note.readyHint}</span>}
        </div>
      )}
    </>
  );
}
