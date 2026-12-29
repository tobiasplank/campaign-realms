/**
 * A running pursuit on the distance track, for DM roles and players (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4, house rule): head, order, track, the turn and beside it who still runs
 * and the log. Loads when a pursuit runs; the fight's own action panel and
 * log come from the page. On phones the action and "End turn" wait in a bar
 * at the bottom.
 */
import { useEffect, useState, type ReactNode } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/chase';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightStart';
import { reachOn } from '../../lib/encounters/chaseTurn';
import { hurdlesOf, passedBy, passingStrikes } from '../../lib/encounters/complications';
import type { AttackOption, RunnerFate } from '../../lib/encounters/events';
import { roleOn } from '../../lib/encounters/trackView';
import type { Combatant } from '../../lib/encounters/state';
import { caughtCharacters, escapeCandidates, trackDecided } from '../../lib/encounters/pursuitState';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import { whenIdle } from '../../lib/ui/whenIdle';
import { OCCUPIED } from '../../lib/ui/occupied';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import Tag from '../base/Tag';
import Toggle from '../base/Toggle';
import CombatantAvatar from './CombatantAvatar';
import type { Fight } from './fightActions';
import PursuitTrack from './PursuitTrack';
import PursuitTurn from './PursuitTurn';
import type { TargetNote } from './TargetPicker';
import { useCreatureKinds } from './useChains';
import '../../styles/fight.css';
import styles from '../../styles/chase.late.css?url';

export { styles };

const PursuitPlaces = later(() => import('./PursuitPlaces'), { spinner: true });
const PursuitClosing = later(() => import('./PursuitClosing'), { spinner: true });
const PursuitIdea = later(() => import('./PursuitIdea'));
const PursuitPassing = later(() => import('./PursuitPassing'));
const PursuitDecided = later(() => import('./PursuitDecided'), { spinner: true });
const PursuitCaught = later(() => import('./PursuitCaught'));
const PursuitEnd = later(() => import('./PursuitEnd'));

export interface PursuitViewProps {
  fight: Fight;
  /** The fight's action panel; it asks how far a target is */
  panel: (distance: (from: string, to: string, option: AttackOption | null) => TargetNote | null) => ReactNode;
  /** A reaction prompt chose something: the panel opens for it */
  asked: string | null;
  log: ReactNode;
  /** Prompts of the fight that also come up while running: saves, reactions, what a pause changed */
  prompts: ReactNode;
  /** DM roles: the panel that adds participants, while it is open */
  adding: ReactNode;
  onAdd: () => void;
  onPause: () => void;
  onSelect: (pid: string) => void;
}

type Status = 'running' | 'held' | 'wayside' | RunnerFate;
const STATUSES: readonly Status[] = ['running', 'wayside', 'held', 'escaped', 'caught', 'breathless', 'stopped'];
/** Shown only once someone has it */
const RARE: ReadonlySet<Status> = new Set(['stopped', 'wayside']);

export default function PursuitView({ fight, panel, asked, log, prompts, adding, onAdd, onPause, onSelect }: PursuitViewProps) {
  const { dictionary, lang, t: run, state, isDm, busy, current, mine, title, advance, ownInFight, you, say, portraits, hiddenRolls } = fight;
  const t = dictionary.chase;
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [barNote, setBarNote] = useState<HTMLElement | null>(null);
  const [placing, setPlacing] = useState(false);
  const [ending, setEnding] = useState(false);
  /** The fight's action panel is open for this turn */
  const [opened, setOpened] = useState<number | null>(null);
  useEffect(() => {
    if (asked !== null) setOpened(state.turnSeq);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a prompt opens the panel once
  }, [asked]);
  // A capture shows with what is here by then: asking for it only then would tell the server ([SEC-1])
  useCreatureKinds();
  useEffect(
    () =>
      whenIdle(() => {
        PursuitCaught.preload();
        PursuitDecided.preload();
      }),
    [],
  );
  const { track } = state;
  if (!track) return null;

  const feet = (value: number) => formatMeasure(value, 'foot', lang);
  /** Rounds count through the whole encounter, also in a pursuit */
  const round = Math.max(1, state.round);
  const surroundings = track.surroundings ? dictionary.fightStart.setup.places[track.surroundings] : null;
  const runner = current && track.runners.find((entry) => entry.pid === current.pid && entry.out === null && roleOn(state, entry.pid) !== null);
  const acts = !!current && (isDm || mine(current));
  const { closing } = track;
  /** Nobody could slip away: the closing step only asks what gets in the way */
  const noSight = closing?.tries.length === 0 && escapeCandidates(state).length === 0;
  /** Nobody flees or nobody hunts any more */
  const decided = trackDecided(state);
  /** Own ideas of players that wait for a DM role's answer */
  const ideas = isDm && !closing ? (track.complication?.ideas ?? []).filter((idea) => idea.answer === null && hurdlesOf(state, idea.pid).some((open) => open.hurdle === 'scene')) : [];
  /** Someone runs past a creature at the side of the way: DM roles are asked for creatures, players for their characters */
  const asks = (pid: string) => state.combatants.some((item) => item.pid === pid && (item.kind === 'pc' ? mine(item) : isDm));
  const passings = passedBy(state).filter(({ by }) => asks(by));
  const strikes = passingStrikes(state).filter(({ pid }) => asks(pid));
  /** Own characters the pursuers caught; for DM roles the list beside the track says it */
  const caught = isDm ? [] : caughtCharacters(state).filter(mine);
  const endable = fight.mayEnd;
  // It stands out once the turn has done something, or when there is nothing to do on the track
  const done = !runner || runner.ran === state.round || (current?.spent.includes('action') ?? false);
  const endTurn = (className?: string) => (
    <Button variant={done ? 'primary' : 'secondary'} icon="chevron-right" busy={busy === 'turn'} disabled={busy !== null} onClick={advance} className={className}>
      {t.endTurn}
    </Button>
  );

  const distance = (from: string, to: string, option: AttackOption | null): TargetNote | null => {
    const reached = option && reachOn(state, from, to, option);
    if (!reached) return null;
    const note = reached.missing > 0 ? formatMessage(t.attack.missing, { distance: feet(reached.missing) }) : reached.far ? t.attack.far : reached.close ? t.attack.close : null;
    return { text: [formatMessage(t.attack.away, { distance: feet(reached.feet) }), note].filter(Boolean).join(' · '), out: reached.missing > 0 };
  };
  /** At the end of the round nobody acts */
  const acting = closing ? null : state.turn;
  const ordered = state.combatants.filter((item) => item.initiative !== null && !item.away && (track.runners.find((entry) => entry.pid === item.pid)?.out ?? null) === null);
  const acted = (item: Combatant) => track.runners.find((entry) => entry.pid === item.pid)?.led === state.round || state.turns.some((turn) => turn.pid === item.pid && turn.round === state.round);
  const statusOf = (pid: string): Status => {
    const fate = track.runners.find((entry) => entry.pid === pid)?.fate;
    return fate ?? (roleOn(state, pid) === null ? 'wayside' : state.holds.some((hold) => hold.target === pid) ? 'held' : 'running');
  };
  const parts = state.combatants.filter((item) => track.runners.some((entry) => entry.pid === item.pid));

  const mayOpen = isDm || ownInFight.length > 0;
  // Whoever isn't on the track acts with the fight's panel alone
  const open = opened === state.turnSeq || (acts && !runner);
  const extra = mayOpen && (
    <div className="space-y-3">
      {(!acts || runner) && (
        <Button size="sm" variant="ghost" icon={open ? 'close' : 'sparkles'} aria-expanded={open} onClick={() => setOpened(open ? null : state.turnSeq)}>
          {open ? t.turn.closePanel : acts ? t.turn.otherActions : t.turn.reactions}
        </Button>
      )}
      {open && panel(distance)}
    </div>
  );

  return (
    <div className="realm-chase">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="running-encounter" className="flex flex-wrap items-center gap-2 font-serif text-xl font-semibold text-heading">
            <Icon name="footprints" className="text-accent" />
            {title || state.title || run.untitled}
            <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
          </h2>
          <p className="text-sm text-fg-secondary">{surroundings ? formatMessage(t.subtitle, { round, place: surroundings }) : formatMessage(t.subtitlePlain, { round })}</p>
          {isDm && fight.onHiddenRolls && !state.ended && <Toggle size="sm" checked={hiddenRolls} onChange={fight.onHiddenRolls} label={run.hiddenRolls} description={t.scene.hiddenHint} className="mt-1 max-w-md" />}
          {hiddenRolls && !isDm && (
            <p className="flex items-center gap-1 text-2xs text-fg-muted">
              <Icon name="eye-off" />
              {run.hiddenRollsOn}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {endable && endTurn('realm-turn-bar-twin')}
          {isDm && (
            <>
              <Button variant="secondary" icon="flag" disabled={busy !== null} onClick={() => setEnding(true)}>
                {t.endPursuit}
              </Button>
              <Button variant="secondary" icon="circle-pause" disabled={busy !== null} onClick={onPause}>
                {dictionary.encounters.pause.action}
              </Button>
              <ActionMenu
                label={t.more}
                items={[
                  { id: 'places', label: t.change, icon: 'users', onSelect: () => setPlacing(true) },
                  { id: 'add', label: t.add, icon: 'plus', onSelect: onAdd },
                ]}
              />
            </>
          )}
        </div>
      </header>

      {caught.length > 0 && <PursuitCaught dictionary={dictionary} lang={lang} state={state} caught={caught} you={you} say={say} />}

      <ol className="realm-chase-order" aria-label={t.order}>
        {ordered.map((item) => (
          <li key={item.pid} aria-current={item.pid === acting ? 'step' : undefined}>
            <button type="button" className="realm-chase-order__entry text-xs" data-current={item.pid === acting ? 'true' : undefined} data-done={item.pid !== acting && acted(item) ? 'true' : undefined} onClick={() => onSelect(item.pid)}>
              <span className="realm-chase-order__face inline-flex">
                <CombatantAvatar combatant={item} portraits={portraits} size="xs" plain />
              </span>
              {item.name}
            </button>
          </li>
        ))}
        {closing && (
          <li aria-current="step">
            <span className="realm-chase-order__entry text-xs" data-current="true">
              <Icon name={noSight ? 'dices' : 'eye'} />
              {noSight ? t.scene.step : t.closing.step}
            </span>
          </li>
        )}
      </ol>

      <PursuitTrack dictionary={dictionary} lang={lang} state={state} portraits={portraits} onSelect={onSelect} />
      {adding}
      {prompts}

      {passings.length + strikes.length > 0 && <PursuitPassing fight={fight} passings={passings} strikes={strikes} />}

      {placing ? (
        <PursuitPlaces fight={fight} onClose={() => setPlacing(false)} />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 lg:grid-cols-[minmax(0,1fr)_21rem]">
          {decided ? (
            <PursuitDecided fight={fight} decided={decided} onFight={() => setEnding(true)} />
          ) : closing ? (
            <PursuitClosing key={closing.seq} fight={fight} />
          ) : (
            current && (
              <div {...(acts ? OCCUPIED : {})} className="grid grid-cols-[minmax(0,1fr)] gap-3">
                {ideas.map((idea) => (
                  <PursuitIdea key={idea.seq} fight={fight} idea={idea} />
                ))}
                <PursuitTurn key={state.turnSeq} fight={fight} current={current} acts={acts} bar={bar} barNote={barNote} extra={extra} finish={endable && acts && endTurn('realm-turn-bar-twin')} />
              </div>
            )
          )}
          <div className="grid content-start gap-3">
            <section className="rounded-xl border border-line-subtle bg-surface space-y-2 p-3" aria-labelledby="pursuit-parts">
              <h3 id="pursuit-parts" className="font-serif text-xs text-fg-secondary">
                {t.status.title}
              </h3>
              <dl className="realm-chase-status grid gap-2 text-xs">
                {STATUSES.map((status) => {
                  const items = parts.filter((item) => statusOf(item.pid) === status);
                  if (items.length === 0 && RARE.has(status)) return null;
                  return (
                    <div key={status} data-empty={items.length === 0 ? 'true' : undefined}>
                      <dt className="text-fg-secondary">{t.status[status]}</dt>
                      <dd className="flex flex-wrap gap-x-3 gap-y-1.5">
                        {items.length === 0 ? (
                          <span className="text-fg-muted">{t.status.nobody}</span>
                        ) : (
                          items.map((item) => (
                            <span key={item.pid} className="inline-flex items-center gap-1.5 font-semibold text-fg">
                              <CombatantAvatar combatant={item} portraits={portraits} size="xs" plain />
                              {item.name}
                            </span>
                          ))
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </section>
            <section className="rounded-xl border border-line-subtle bg-surface space-y-2 p-3" aria-labelledby="pursuit-log">
              <h3 id="pursuit-log" className="font-serif text-xs text-fg-secondary">
                {t.log.title}
              </h3>
              {log}
            </section>
          </div>
        </div>
      )}

      {isDm && ending && <PursuitEnd fight={fight} onClose={() => setEnding(false)} />}
      {endable && !placing && (
        <div className="realm-turn-bar">
          <div className="realm-chase-bar__inner">
            <div ref={setBarNote} className="realm-chase-bar__note" />
            <div className="realm-chase-bar__buttons">
              <span ref={setBar} className="contents" />
              {endTurn()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
