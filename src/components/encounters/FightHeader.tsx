/**
 * Head of a running fight (split from EncounterRun.tsx, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9; redesign, stage 7): upon the
 * painting stand the title, the round with whose turn it is and who comes
 * after, what the reader's character still has this turn, and the strip of
 * pictures. DM roles find the ways that concern the whole fight beside it, on
 * narrow screens they wait behind the three dots as a player's do.
 */
import { useState, type ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import type { EncounterResult } from '../../lib/encounters/events';
import { formatMessage } from '../../lib/ui/format';
import type { Fight } from './fightActions';
import { useUpNextSignal } from './UpNext';
import '../../styles/fight.css';

interface FightHeaderProps {
  fight: Fight;
  /** Three columns stand below: a DM role's ways are written out */
  wide: boolean;
  /** "You're next", for the live line (S7) */
  upNextText: string | null;
  /** The result the fight looks decided with */
  decided: EncounterResult | null;
  /** DM roles have the corrections open */
  corrections: boolean;
  onCorrections: () => void;
  /** DM roles have the start form of a pursuit open */
  pursuing: boolean;
  onPursuing: () => void;
  onAdd: () => void;
  onPause: () => void;
  /** DM roles: opens the relations; null in a fight without factions */
  onFactions: (() => void) | null;
  /** Opens everyone in the fight and what happened; null where they stand in columns or the list below */
  onEveryone: (() => void) | null;
  onLog: (() => void) | null;
  /** What the reader's one character still has this turn */
  economy: ReactNode;
  strip: ReactNode;
}

export default function FightHeader({ fight, wide, upNextText, decided, corrections, onCorrections, pursuing, onPursuing, onAdd, onPause, onFactions, onEveryone, onLog, economy, strip }: FightHeaderProps) {
  const { dictionary, t, title, isDm, whole, course, busy, state, next, loaded, current, mine, say, send, lobby, chasing, ownInFight, hiddenRolls, onLoot, end } = fight;
  const words = t.head;
  const [ending, setEnding] = useState(false);
  const [signal, toggleSignal] = useUpNextSignal();
  /** A player who joined later knows only a part of the fight: nothing about its course is certain here */
  const partly = !isDm && !whole;
  const fightsHere = !isDm && state.combatants.some(mine);
  const running = !lobby && !chasing;
  const line = partly
    ? t.partly.head
    : chasing
      ? dictionary.encounters.pursuit.title
      : state.round === 0
        ? t.notStarted
        : !current
          ? formatMessage(t.round, { round: state.round })
          : wide && next && next.pid !== current.pid // A narrow strip shows who comes next
            ? say(words.turnNext, { name: current.pid, next: next.pid }, { round: state.round })
            : say(words.turn, { name: current.pid }, { round: state.round });

  /** Beside the order of a running fight stand these two already */
  const alone: ActionMenuItem[] = [
    { id: 'add', label: t.addParticipants, icon: 'plus', onSelect: onAdd },
    { id: 'corrections', label: corrections ? t.correctionsDone : t.corrections, icon: 'wrench', onSelect: onCorrections },
  ];
  const pursuit: ActionMenuItem[] = isDm && running && !state.track ? [{ id: 'pursuit', label: dictionary.encounters.pursuit.startButton, icon: 'footprints', disabled: !course, onSelect: onPursuing }] : [];
  const log: ActionMenuItem[] = onLog ? [{ id: 'log', label: words.happened, icon: 'scroll-text', onSelect: onLog }] : [];
  const items: ActionMenuItem[] = isDm
    ? [
        ...log,
        ...alone,
        ...(onFactions ? [{ id: 'factions', label: dictionary.encounters.factions.title, icon: 'flag', onSelect: onFactions } as const] : []),
        ...pursuit,
        { id: 'pause', label: dictionary.encounters.pause.action, icon: 'circle-pause', disabled: busy !== null, onSelect: onPause },
        { id: 'end', label: t.end, icon: 'flag', tone: 'danger', separated: true, disabled: busy !== null, onSelect: () => setEnding(true) },
      ]
    : [
        ...log,
        ...(fightsHere ? [{ id: 'signal', label: t.youreNext.signal, icon: signal ? 'bell' : 'bell-off', selected: signal, onSelect: toggleSignal } as const] : []),
        // The button beside the menu takes giving up back
        ...(running
          ? ownInFight
              .filter((item) => !item.gaveUp)
              .map((item, index) => ({
                id: `giveup:${item.pid}`,
                label: ownInFight.length > 1 ? formatMessage(t.giveUpNamed, { name: item.name }) : t.giveUp,
                icon: 'flag' as const,
                tone: 'danger' as const,
                separated: index === 0,
                disabled: busy !== null,
                onSelect: () => void send(`giveup:${item.pid}`, [{ scope: 'all', event: { t: 'giveup', pid: item.pid, on: true } }]),
              }))
          : []),
      ];

  return (
    <header className="realm-fight-head" data-wide={wide || undefined}>
      <div className="realm-fight-head__words realm-on-picture">
        <h2 id="running-encounter" className="realm-fight-head__title">
          {title || state.title || t.untitled}
        </h2>
        <p className={!isDm && current && mine(current) && !partly ? 'font-bold' : undefined}>{line}</p>
        <p className="font-bold text-gold empty:hidden" aria-live="polite">
          {upNextText}
        </p>
        {loaded.unreadable > 0 && !partly && <p className="text-2xs text-warning">{formatMessage(t.unreadable, { count: loaded.unreadable })}</p>}
        {hiddenRolls && !isDm && (
          <p className="flex items-center gap-1.5 text-2xs text-fg-secondary">
            <Icon name="eye-off" />
            {t.hiddenRollsOn}
          </p>
        )}
        {economy}
      </div>
      <div className={wide && isDm ? 'realm-fight-head__ways realm-picture-actions' : 'realm-fight-head__ways'}>
        {!chasing && isDm && fight.mapButton && <div className="realm-fight-head__map">{fight.mapButton}</div>}
        {wide && isDm ? (
          <>
            {!running &&
              alone.map((way) => (
                <Button key={way.id} icon={way.icon} aria-pressed={way.id === 'corrections' ? corrections : undefined} onClick={way.onSelect}>
                  {way.label}
                </Button>
              ))}
            <Button icon="circle-pause" disabled={busy !== null} onClick={onPause}>
              {dictionary.encounters.pause.action}
            </Button>
            {pursuit.length > 0 && (
              <Button icon="footprints" aria-pressed={pursuing} disabled={!course} onClick={onPursuing}>
                {dictionary.encounters.pursuit.startButton}
              </Button>
            )}
            {onFactions && (
              <Button icon="flag" onClick={onFactions}>
                {dictionary.encounters.factions.title}
              </Button>
            )}
            <Button variant="danger" disabled={busy !== null} busy={busy === 'end' || busy === 'loot'} onClick={() => setEnding(true)}>
              {words.end}
            </Button>
          </>
        ) : (
          items.length > 0 && <ActionMenu label={words.menu} busy={busy === 'end' || busy === 'loot'} items={items} />
        )}
      </div>
      {strip}
      {!isDm &&
        running &&
        ownInFight
          .filter((item) => item.gaveUp)
          .map((item) => (
            <div key={item.pid} className="realm-fight-head__quit realm-on-picture">
              <p className="realm-fight-heading">{ownInFight.length > 1 ? formatMessage(t.quitNamed, { name: item.name }) : t.quit}</p>
              <Button icon="swords" disabled={busy !== null} onClick={() => void send(`giveup:${item.pid}`, [{ scope: 'all', event: { t: 'giveup', pid: item.pid, on: false } }])}>
                {ownInFight.length > 1 ? formatMessage(t.rejoinNamed, { name: item.name }) : t.rejoin}
              </Button>
            </div>
          ))}
      {onEveryone && (
        <div className="realm-fight-head__everyone realm-on-picture">
          <Button size="sm" aria-haspopup="dialog" onClick={onEveryone}>
            {words.everyone}
          </Button>
        </div>
      )}
      {isDm && (
        <Dialog open={ending} title={words.endTitle} onClose={() => setEnding(false)} closeLabel={dictionary.ui.close} size="sm">
          <div className="space-y-4 pb-3">
            <p className="text-sm">{onLoot ? words.endText : words.endOnly}</p>
            <div className="flex flex-col items-center gap-1 pt-1">
              {onLoot ? (
                <Button variant="primary" icon="package" fullWidth disabled={busy !== null} onClick={() => { setEnding(false); void end(true, decided ?? undefined); }}>
                  {t.endLoot}
                </Button>
              ) : (
                <Button variant="primary" fullWidth onClick={() => setEnding(false)}>
                  {words.endKeep}
                </Button>
              )}
              <Button variant="danger" disabled={busy !== null} onClick={() => { setEnding(false); void end(false, decided ?? undefined); }}>
                {onLoot ? words.endWithout : t.end}
              </Button>
              {onLoot && <Button onClick={() => setEnding(false)}>{words.endKeep}</Button>}
            </div>
          </div>
        </Dialog>
      )}
    </header>
  );
}
