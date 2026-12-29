/**
 * Head of a running fight (split from EncounterRun.tsx, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9): title, round, whose turn it
 * is, and the buttons for the whole fight.
 */
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import Toggle from '../base/Toggle';
import '../../i18n/parts/encounters';
import type { EncounterResult } from '../../lib/encounters/events';
import { formatMessage } from '../../lib/ui/format';
import type { Fight } from './fightActions';
import { UpNextSignalToggle } from './UpNext';
import '../../styles/fight.css';

interface FightHeaderProps {
  fight: Fight;
  /** "You're next", for the live line (S7) */
  upNextText: string | null;
  /** Phones: "End turn" waits at the bottom of the screen instead (G8) */
  turnBar: boolean;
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
}

export default function FightHeader({ fight, upNextText, turnBar, decided, corrections, onCorrections, pursuing, onPursuing, onAdd, onPause, onFactions }: FightHeaderProps) {
  const { dictionary, t, title, isDm, whole, course, busy, state, next, loaded, current, mine, say, send, lobby, chasing, ownInFight, hiddenRolls, onHiddenRolls, onLoot, advance, end } = fight;
  /** A player who joined later knows only a part of the fight: nothing about its course is certain here */
  const partly = !isDm && !whole;
  const fightsHere = !isDm && state.combatants.some(mine);
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <h2 id="running-encounter" className="flex items-center gap-2 font-serif text-xl font-semibold text-heading">
          <Icon name="swords" className="text-accent" />
          {title || state.title || t.untitled}
        </h2>
        <p className="text-sm text-fg-secondary">
          {partly ? t.partly.head : chasing ? dictionary.encounters.pursuit.title : state.round > 0 ? formatMessage(t.round, { round: state.round }) : t.notStarted}
          {current && !chasing && !partly && ` · ${say(t.turnOf, { name: current.pid })}`}
        </p>
        {loaded.unreadable > 0 && !partly && <p className="text-2xs text-warning">{formatMessage(t.unreadable, { count: loaded.unreadable })}</p>}
        {isDm && onHiddenRolls && !state.ended && <Toggle size="sm" checked={hiddenRolls} onChange={onHiddenRolls} label={t.hiddenRolls} description={t.hiddenRollsHint} className="max-w-md" />}
        {hiddenRolls && !isDm && (
          <p className="flex items-center gap-1 text-2xs text-fg-muted">
            <Icon name="eye-off" />
            {t.hiddenRollsOn}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {fightsHere && <UpNextSignalToggle dictionary={dictionary} />}
          <p className="text-sm font-semibold text-accent" aria-live="polite">
            {upNextText}
          </p>
        </div>
      </div>
      {isDm ? (
        <div className="flex flex-wrap gap-2">
          {!chasing && !lobby && (
            <Button variant="primary" icon="chevron-right" busy={busy === 'turn'} disabled={!course || !next || busy !== null} onClick={advance} className={turnBar ? 'realm-turn-bar-twin' : undefined}>
              {state.turn ? t.endTurn : t.startFight}
            </Button>
          )}
          {!lobby && !chasing && !state.track && (
            <Button variant="secondary" icon="footprints" aria-pressed={pursuing} disabled={!course} onClick={onPursuing}>
              {dictionary.encounters.pursuit.startButton}
            </Button>
          )}
          <Button variant="ghost" icon="wrench" aria-pressed={corrections} onClick={onCorrections}>
            {corrections ? t.correctionsDone : t.corrections}
          </Button>
          <Button variant="ghost" icon="plus" onClick={onAdd}>
            {t.addParticipants}
          </Button>
          {!chasing && fight.mapButton}
          {onFactions && (
            <Button variant="secondary" icon="flag" onClick={onFactions}>
              {dictionary.encounters.factions.title}
            </Button>
          )}
          <Button variant="secondary" icon="circle-pause" disabled={busy !== null} onClick={onPause}>
            {dictionary.encounters.pause.action}
          </Button>
          {onLoot && (
            <ConfirmButton variant="secondary" icon="package" confirmLabel={t.confirmEndLoot} busy={busy === 'loot'} disabled={busy !== null} onConfirm={() => end(true, decided ?? undefined)}>
              {t.endLoot}
            </ConfirmButton>
          )}
          <ConfirmButton variant="danger" icon="flag" confirmLabel={t.confirmEnd} busy={busy === 'end'} disabled={busy !== null} onConfirm={() => end(false, decided ?? undefined)}>
            {t.end}
          </ConfirmButton>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {current && mine(current) && next && !chasing && (
            <Button variant="primary" icon="chevron-right" busy={busy === 'turn'} disabled={!course || busy !== null} onClick={advance} className={turnBar ? 'realm-turn-bar-twin' : undefined}>
              {t.endMyTurn}
            </Button>
          )}
          {!lobby &&
            !chasing &&
            ownInFight
              .filter((item) => item.gaveUp)
              .map((item) => (
                <Button key={item.pid} variant="secondary" icon="swords" disabled={busy !== null} onClick={() => void send(`giveup:${item.pid}`, [{ scope: 'all', event: { t: 'giveup', pid: item.pid, on: false } }])}>
                  {ownInFight.length > 1 ? formatMessage(t.rejoinNamed, { name: item.name }) : t.rejoin}
                </Button>
              ))}
          {/* Giving up sits in a menu (G8); the rejoin button above takes it back */}
          {!lobby && !chasing && ownInFight.some((item) => !item.gaveUp) && (
            <ActionMenu
              label={t.moreActions}
              busy={busy !== null && busy.startsWith('giveup:')}
              items={ownInFight
                .filter((item) => !item.gaveUp)
                .map((item) => ({
                  id: `giveup:${item.pid}`,
                  label: ownInFight.length > 1 ? formatMessage(t.giveUpNamed, { name: item.name }) : t.giveUp,
                  icon: 'flag' as const,
                  tone: 'danger' as const,
                  disabled: busy !== null,
                  onSelect: () => void send(`giveup:${item.pid}`, [{ scope: 'all', event: { t: 'giveup', pid: item.pid, on: true } }]),
                }))}
            />
          )}
        </div>
      )}
    </div>
  );
}
