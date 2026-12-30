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
import { mayBeFoe, opposes, relationBetween, type Combatant, type EncounterState } from '../../lib/encounters/state';
import type { CastOption } from '../../lib/play/spellbook';
import type { ActAction } from '../../lib/play/standardActions';
import type { Say } from '../../lib/ui/address';
import { plainTerm, termText } from '../../lib/terms/terms';
import { formatMessage } from '../../lib/ui/format';
import { actionTexts } from './actionTexts';
import { ACT_ICONS } from './logSymbols';
import TargetPicker, { type TargetNote } from './TargetPicker';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/fight.css';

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
  const standing = opponents.filter((item) => item.health !== 'defeated').map((item) => item.pid);
  /** "All opponents" becomes "Clear" in the same place, so the rows below never move */
  const allChosen = standing.every((pid) => targets.includes(pid));
  // The points of a pool go to one creature at a time, as an attack of a sheet or of a Multiattack does
  const single = !!poolPoints || !!queue || acting !== null || (!isDm && kind === 'attack' && !spell);
  const toggleTarget = (pid: string) => onTargets(single ? [pid] : targets.includes(pid) ? targets.filter((other) => other !== pid) : [...targets, pid]);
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
  // An attack is meant for opponents who still stand and for those players can't place yet, under a heading that says so:
  // everyone else waits behind a button, unless nobody is left or one of them is chosen
  const harms = !heals && !acting && (kind !== 'effect' || !!option?.damage);
  const likely = harms ? pool.filter((item) => item.health !== 'defeated' && mayBeFoe(state, actor, item)) : pool;
  const others = likely.length > 0 ? pool.filter((item) => !likely.includes(item)) : [];
  const [everyone, setEveryone] = useState(false);
  useEffect(() => setEveryone(false), [actor.pid, chosenLabel]);
  const open = everyone || others.some((item) => targets.includes(item.pid));
  const listed = open || others.length === 0 ? [...likely, ...pool.filter((item) => !likely.includes(item))] : likely;
  const noteOf = distance && ((item: Combatant) => distance(actor.pid, item.pid, option));
  const take = () => (allies.length > 0 ? setAsking(true) : onAct());

  return (
    <>
      <div>
        {chosenLabel && (
          <h3 className="realm-fight-heading realm-fight-heading--action">
            {chosenLabel}
            {spell && (
              <button type="button" className="realm-details-link ml-2" aria-haspopup="dialog" aria-label={formatMessage(dictionary.sheetInfo.details, { name: spell.name })} onClick={() => onSpellDetails(spell)}>
                {dictionary.ui.details}
              </button>
            )}
          </h3>
        )}
        {option && <p className="text-sm text-fg-secondary">{summary(option)}</p>}
        {acting && <p className="text-sm text-fg-secondary">{dictionary.characters.sheet.actions[acting].summary}</p>}
        {option?.mastery && <p className="text-2xs text-fg-secondary">{formatMessage(t.masteryRule, { name: masteryName(option) ?? '', text: plainTerm(termText(option.mastery, dictionary)) })}</p>}
      </div>
      {queue && (
        <div className="flex flex-wrap items-center gap-x-5">
          <p className="text-sm">
            <b>{formatMessage(queue.free ? field.aim.step : t.multiStep, { step: queue.step + 1, count: queue.steps.length })}</b>
            {!queue.free && <span className="block text-2xs text-fg-secondary">{queue.steps.join(', ')}</span>}
          </p>
          <Button size="sm" onClick={onStopQueue}>
            {t.multiStop}
          </Button>
        </div>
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
          <div className="flex flex-wrap items-center gap-x-5">
            <h4 className="mr-auto text-sm font-bold text-fg">{mayTarget ? t.targetsOptional : single ? field.aim.who : kind === 'attack' ? field.aim.each : field.aim.who}</h4>
            {!single && opponents.length > 1 && !allChosen && (
              <Button size="sm" onClick={() => onTargets(standing)}>
                {t.allOpponents}
              </Button>
            )}
            {lastTarget && !targets.includes(lastTarget) && (
              <Button size="sm" icon="history" onClick={() => onTargets(single ? [lastTarget] : [...targets, lastTarget])}>
                {formatMessage(t.lastTarget, { name: nameOf(lastTarget) })}
              </Button>
            )}
            {!single && targets.length > 0 && (allChosen || opponents.length < 2) && (
              <Button size="sm" onClick={() => onTargets([])}>
                {t.clearTargets}
              </Button>
            )}
          </div>
          {state.factions.length > 0 ? (
            <FactionTargets dictionary={dictionary} state={state} actor={actor} pool={listed} chosen={targets} isDm={isDm} portraits={portraits} single={single} onToggle={toggleTarget} noteOf={noteOf} />
          ) : (
            <TargetPicker dictionary={dictionary} pool={listed} chosen={targets} isDm={isDm} portraits={portraits} label={field.aim.who} single={single} onToggle={toggleTarget} noteOf={noteOf} />
          )}
          {others.length > 0 && !others.some((item) => targets.includes(item.pid)) && (
            <Button size="sm" icon={open ? 'chevron-up' : 'chevron-down'} aria-expanded={open} onClick={() => setEveryone(!open)}>
              {open ? field.aim.fewer : formatMessage(field.aim.others, { count: others.length })}
            </Button>
          )}
        </div>
      )}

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
            <Button size="sm" onClick={() => onTargets(targets.filter((pid) => !allies.some((item) => item.pid === pid)))}>
              {f.otherTarget}
            </Button>
          </span>
        </Alert>
        </div>
      ) : (
        <>
        <div className="space-y-3">
          {kind === 'attack' && !acting && (
            <SegmentedControl
              options={[
                { value: 'disadvantage' as const, label: play.disadvantage },
                { value: 'normal' as const, label: play.normal },
                { value: 'advantage' as const, label: play.advantage },
              ]}
              value={mode}
              onChange={onMode}
              className="realm-fight-modes w-full"
              label={t.mode}
            />
          )}
          {extra}
        </div>
        <div className="realm-target-go" data-ready={!needsTargets || targets.length > 0 || undefined}>
          {waiting?.onKeep && (
            <Button variant="primary" fullWidth icon="hourglass" disabled={(!acting && !option) || spent} onClick={waiting.onKeep}>
              {field.note.keep}
            </Button>
          )}
          {(!waiting || waiting.ready) && (
            <Button
              variant={waiting?.onKeep ? undefined : 'primary'}
              fullWidth
              icon={acting ? ACT_ICONS[acting] : heals ? 'heart' : spell ? 'wand' : 'swords'}
              disabled={busy || (acting ? needsTargets && targets.length !== 1 : !option || (needsTargets && targets.length === 0) || spent)}
              onClick={take}
            >
              {waiting ? field.note.ready : acting ? t.takeAction : kind === 'attack' ? (targets.length > 1 ? formatMessage(t.rollEach, { count: targets.length }) : t.roll) : spell ? t.cast : t.use}
            </Button>
          )}
          {needsTargets && targets.length === 0 && !waiting?.onKeep && <p className="text-center text-2xs text-fg-secondary">{t.chooseTarget}</p>}
          {waiting?.ready && <p className="text-center text-2xs text-fg-secondary">{field.note.readyHint}</p>}
        </div>
        </>
      )}
    </>
  );
}
