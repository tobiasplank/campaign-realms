/**
 * A running pursuit on the distance track, for DM roles and players (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4, house rule; redesign, stage 7): head and track upon the painting of the
 * surroundings, below them the turn or the end of the round, and beside it
 * who no longer runs and what happened. Loads when a pursuit runs; the
 * fight's own action panel and its log come from the page.
 */
import { useEffect, useState, type ReactNode } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/chase';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightStart';
import { reachOn } from '../../lib/encounters/chaseTurn';
import { hurdlesOf, passedBy, passingStrikes } from '../../lib/encounters/complications';
import type { AttackOption } from '../../lib/encounters/events';
import type { Combatant } from '../../lib/encounters/state';
import { roleOn } from '../../lib/encounters/trackView';
import { caughtCharacters, trackDecided, trackEnds } from '../../lib/encounters/pursuitState';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import { useWide } from '../../lib/ui/useWide';
import { whenIdle } from '../../lib/ui/whenIdle';
import { OCCUPIED } from '../../lib/ui/occupied';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import Tag from '../base/Tag';
import Toggle from '../base/Toggle';
import ChaseGroups from './ChaseGroups';
import type { Fight } from './fightActions';
import FightNews from './FightNews';
import InitiativeTrack from './InitiativeTrack';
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
  /** Opens what happened; null before the first action */
  onLog: (() => void) | null;
  /** Prompts of the fight that also come up while running: saves, reactions, what a pause changed */
  prompts: ReactNode;
  /** DM roles: the panel that adds participants, while it is open */
  adding: ReactNode;
  onAdd: () => void;
  onPause: () => void;
  onSelect: (pid: string) => void;
}

export default function PursuitView({ fight, panel, asked, onLog, prompts, adding, onAdd, onPause, onSelect }: PursuitViewProps) {
  const { dictionary, lang, t: run, state, isDm, busy, current, mine, title, advance, ownInFight, you, say, portraits, hiddenRolls, next } = fight;
  const t = dictionary.chase;
  const wide = useWide('64rem');
  const [placing, setPlacing] = useState(false);
  /** The end is asked for: `fight` when they go back to fighting */
  const [ending, setEnding] = useState<'end' | 'fight' | null>(null);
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
  const runner = current && track.runners.find((entry) => entry.pid === current.pid && entry.out === null && roleOn(state, entry.pid) !== null);
  const acts = !!current && (isDm || mine(current));
  const { closing } = track;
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
  const finish = (primary: boolean) => (
    <Button variant={primary ? 'primary' : undefined} fullWidth={primary && !wide} icon={primary ? undefined : 'chevron-right'} busy={busy === 'turn'} disabled={busy !== null} onClick={advance}>
      {t.endTurn}
    </Button>
  );

  const distance = (from: string, to: string, option: AttackOption | null): TargetNote | null => {
    const reached = option && reachOn(state, from, to, option);
    if (!reached) return null;
    const note = reached.missing > 0 ? formatMessage(t.attack.missing, { distance: feet(reached.missing) }) : reached.far ? t.attack.far : reached.close ? t.attack.close : null;
    return { text: [formatMessage(t.attack.away, { distance: feet(reached.feet) }), note].filter(Boolean).join(', '), out: reached.missing > 0 };
  };
  /** At the end of the round nobody acts */
  const acting = closing ? null : state.turn;
  const runnerOf = (item: Combatant) => track.runners.find((entry) => entry.pid === item.pid);
  const runs = (item: Combatant) => runnerOf(item)?.out === null;
  /** What is over for a combatant: the pursuit, or its turn this round */
  const over = (item: Combatant): string | null => {
    const mover = runnerOf(item);
    if (mover && mover.out !== null) return mover.fate ? t.status[mover.fate] : t.status.gone;
    return item.acted === state.round || mover?.led === state.round || state.turns.some((turn) => turn.pid === item.pid && turn.round === state.round) ? t.status.acted : null;
  };
  const line = decided
    ? formatMessage(t.now.decided, { round })
    : closing
      ? formatMessage(t.now.closing, { round })
      : current
        ? say(track.surroundings ? t.now.placed : t.now.plain, { name: current.pid }, { round, where: track.surroundings ? t.where[track.surroundings] : '' })
        : formatMessage(t.now.decided, { round });

  const mayOpen = isDm || ownInFight.length > 0;
  // Whoever isn't on the track acts with the fight's panel alone
  const open = opened === state.turnSeq || (acts && !runner);
  const panelButton = mayOpen && (!acts || runner) && (
    <Button icon={open ? 'close' : 'zap'} aria-expanded={open} onClick={() => setOpened(open ? null : state.turnSeq)}>
      {open ? t.turn.closePanel : acts ? t.turn.otherActions : t.turn.reactions}
    </Button>
  );

  const places = () => setPlacing(true);
  const items: ActionMenuItem[] = [
    ...(onLog ? [{ id: 'log', label: run.head.happened, icon: 'scroll-text', onSelect: onLog } as const] : []),
    ...(isDm
      ? ([
          { id: 'places', label: t.change, icon: 'users', onSelect: places },
          { id: 'pause', label: dictionary.encounters.pause.action, icon: 'circle-pause', disabled: busy !== null, onSelect: onPause },
          { id: 'fight', label: t.end.fight, icon: 'swords', disabled: busy !== null, onSelect: () => setEnding('fight') },
          { id: 'end', label: t.end.pursuit, icon: 'flag', tone: 'danger', separated: true, disabled: busy !== null, onSelect: () => setEnding('end') },
        ] as const)
      : []),
  ];
  const gone = trackEnds(state).flatMap((end) => {
    const combatant = end.fate ? state.combatants.find((item) => item.pid === end.pid) : undefined;
    return combatant ? [{ combatant, end }] : [];
  });
  /**
   * Who doesn't run is on no track, so only this row opens its values; whoever is out stays for DM roles alone.
   * A narrow page shows nobody twice: whoever runs stands on the track, the others below the turn.
   */
  const shows = (item: Combatant) => item.initiative !== null && (wide || !runs(item)) && (isDm || (runnerOf(item)?.out ?? null) === null);
  const order = (
    <InitiativeTrack
      dictionary={dictionary}
      lang={lang}
      state={state}
      next={closing || decided ? null : (next?.pid ?? null)}
      isDm={isDm}
      round={{ acting: decided ? null : acting, shows, over }}
      portraits={portraits}
      isYou={(item) => !isDm && mine(item)}
      onSelect={(item) => onSelect(item.pid)}
    />
  );
  /** Beside the turn, on a narrow page below it */
  const aside = (
    <>
      {!wide && state.combatants.some((item) => !item.away && shows(item)) && (
        <section className="space-y-2" aria-label={t.status.beside}>
          <h3 className="realm-fight-heading">{t.status.beside}</h3>
          {order}
        </section>
      )}
      {gone.length > 0 && !decided && (
        <section className="space-y-2" aria-labelledby="pursuit-gone">
          <h3 id="pursuit-gone" className="realm-fight-heading">
            {t.status.gone}
          </h3>
          <ChaseGroups dictionary={dictionary} portraits={portraits} entries={gone} />
        </section>
      )}
      {wide && onLog && (
        <section className="space-y-2" aria-labelledby="pursuit-log">
          <h3 id="pursuit-log" className="realm-fight-heading">
            {run.head.happened}
          </h3>
          <FightNews fight={fight} />
          <Button icon="scroll-text" aria-haspopup="dialog" onClick={onLog}>
            {t.log.title}
          </Button>
        </section>
      )}
      {isDm && fight.onHiddenRolls && !state.ended && (
        <div className="realm-surface realm-fight-switches">
          <Toggle checked={hiddenRolls} onChange={fight.onHiddenRolls} label={run.hiddenRolls} description={t.scene.hiddenHint} />
        </div>
      )}
    </>
  );

  return (
    <div className="realm-chase">
      <header className="realm-fight-head" data-wide={wide || undefined}>
        <div className="realm-fight-head__words realm-on-picture">
          <h2 id="running-encounter" className="realm-fight-head__title">
            {title || state.title || run.untitled}
          </h2>
          <p className="flex flex-wrap gap-x-3">
            <span className={!isDm && !closing && !decided && current && mine(current) ? 'font-bold' : undefined}>{line}</span>
            <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
          </p>
          {hiddenRolls && !isDm && (
            <p className="flex items-center gap-1.5 text-2xs text-fg-secondary">
              <Icon name="eye-off" />
              {run.hiddenRollsOn}
            </p>
          )}
        </div>
        <div className="realm-fight-head__ways">
          {wide && isDm ? (
            <>
              <Button icon="users" aria-haspopup="dialog" onClick={places}>
                {t.change}
              </Button>
              <Button icon="circle-pause" disabled={busy !== null} onClick={onPause}>
                {dictionary.encounters.pause.action}
              </Button>
              <Button icon="swords" disabled={busy !== null} onClick={() => setEnding('fight')}>
                {t.end.fight}
              </Button>
              <Button variant="danger" disabled={busy !== null} onClick={() => setEnding('end')}>
                {t.endShort}
              </Button>
            </>
          ) : (
            !wide && items.length > 0 && <ActionMenu label={run.head.menu} items={items} />
          )}
        </div>
        {wide && order}
      </header>

      <PursuitTrack dictionary={dictionary} lang={lang} state={state} portraits={portraits} you={you} acting={acting} onSelect={onSelect} />

      {caught.length > 0 && <PursuitCaught dictionary={dictionary} lang={lang} state={state} caught={caught} you={you} say={say} />}
      {adding}
      {prompts}
      {passings.length + strikes.length > 0 && <PursuitPassing fight={fight} passings={passings} strikes={strikes} />}
      {ideas.map((idea) => (
        <PursuitIdea key={idea.seq} fight={fight} idea={idea} />
      ))}

      {decided ? (
        <PursuitDecided fight={fight} decided={decided} aside={aside} onFight={() => setEnding('fight')} />
      ) : closing ? (
        <PursuitClosing key={closing.seq} fight={fight} wide={wide} aside={aside} />
      ) : (
        current && (
          <div {...(acts ? OCCUPIED : {})}>
            <PursuitTurn key={state.turnSeq} fight={fight} current={current} acts={acts} wide={wide} finish={endable ? finish : null} more={panelButton} panel={mayOpen && open && panel(distance)} aside={aside} />
          </div>
        )
      )}

      {placing && <PursuitPlaces fight={fight} onAdd={() => { setPlacing(false); onAdd(); }} onClose={() => setPlacing(false)} />}
      {isDm && ending && <PursuitEnd fight={fight} toFight={ending === 'fight'} onClose={() => setEnding(null)} />}
    </div>
  );
}
