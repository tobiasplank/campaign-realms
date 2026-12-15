/**
 * The lobby of a running encounter (phase E3), before the first turn:
 * where it happens, the description, the presentation every member pages
 * through on their own, and the sides face to face like a game lobby (G7):
 * every character on its own line with picture and name, equal opponents
 * grouped with their count. Players press "Ready", which rolls their
 * initiative; DM roles may roll for everyone missing and start the fight
 * only once everyone is ready. A header shows the opponents' pictures, the
 * place and the difficulty band; opponents hidden until their first turn
 * are left out for players (they get `playerView`), DM roles see them marked.
 */
import Button from '../base/Button';
import Icon from '../base/Icon';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import type { Camp } from '../../lib/encounters/prepared';
import { entryReady, lobbyEntries } from '../../lib/encounters/lobby';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import SlideViewer from './SlideViewer';
import CombatantAvatar from './CombatantAvatar';
import type { PortraitRef } from '../../lib/rules/srd521/parse';

interface EncounterLobbyProps {
  dictionary: TranslationDictionary;
  state: EncounterState;
  isDm: boolean;
  mine: (item: Combatant) => boolean;
  /** Card portraits of player characters (G1) */
  portraits: ReadonlyMap<string, PortraitRef>;
  /** The label of the request that runs, if any */
  busy: string | null;
  /** Players: roll the initiative of every own character still missing one */
  onReady: () => void;
  /** DM roles: roll every missing initiative at once (absent players) */
  onRollMissing: () => void;
  /** DM roles: start the first turn; only offered once everyone is ready */
  onStart: () => void;
}

export default function EncounterLobby({ dictionary, state, isDm, mine, portraits, busy, onReady, onRollMissing, onStart }: EncounterLobbyProps) {
  const t = dictionary.encounters.lobby;
  const w = dictionary.encounters.wizard;
  const missing = state.combatants.filter((item) => item.initiative === null);
  const own = state.combatants.filter(mine);
  const ownWaiting = own.filter((item) => item.initiative === null);
  const hasNeutral = state.combatants.some((item) => item.side === 'neutral');
  /** The opponents' faces for the header: one per group, at most five */
  const faces = lobbyEntries(state.combatants, 'foe').slice(0, 5);
  const difficulty = state.brief?.difficulty;
  /** Trivial and Beyond High are our own bands (`[LEGAL-3]`) */
  const ownBand = difficulty === 'trivial' || difficulty === 'deadly';

  const camp = (which: Camp, title: string) => {
    const entries = lobbyEntries(state.combatants, which);
    return (
      <div className="space-y-3" data-camp={which}>
        <span className="realm-lobby-side block pb-1 text-xs font-semibold uppercase tracking-wider text-fg-secondary" data-camp={which}>
          {title}
        </span>
        {entries.length === 0 ? (
          // Players never learn whether opponents hide; to them the other side is still unknown
          <span className="flex items-center gap-1.5 text-sm text-fg-muted">
            {which === 'foe' && !isDm && <Icon name="eye-off" />}
            {which === 'foe' && !isDm ? t.unknownOpponents : w.nobody}
          </span>
        ) : (
          <ul className="space-y-3">
            {entries.map((entry) => {
              const first = entry.members[0]!;
              const ready = entryReady(entry);
              const isPc = first.kind === 'pc';
              return (
                <li key={entry.key} className="realm-lobby-fighter flex items-center gap-3" data-waiting={ready ? undefined : 'true'}>
                  <CombatantAvatar combatant={first} portraits={portraits} size="md-lg" />
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className={`break-words font-serif text-lg font-semibold sm:text-2xl ${isPc && mine(first) ? 'text-accent' : 'text-heading'}`}>
                      {entry.name}
                      {entry.members.length > 1 && <span className="ml-2 whitespace-nowrap text-gold">{formatMessage(t.count, { count: entry.members.length })}</span>}
                    </span>
                    {isDm && first.hidden && (
                      <span className="flex items-center gap-1 whitespace-nowrap text-xs text-fg-muted">
                        <Icon name="eye-off" />
                        {t.hiddenUntilTurn}
                      </span>
                    )}
                    {(isPc || !ready) &&
                      (ready ? (
                        <span className="flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-success">
                          <Icon name="check" />
                          {t.ready}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 whitespace-nowrap text-xs text-warning">
                          <Icon name="hourglass" />
                          {t.notReady}
                        </span>
                      ))}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  return (
    <section className="space-y-5" aria-labelledby="encounter-lobby">
      <header className="realm-lobby-hero flex flex-col items-center gap-3 text-center">
        {faces.length > 0 && (
          <ul className="realm-lobby-hero__faces flex items-center justify-center" aria-label={t.facesLabel}>
            {faces.map((entry) => (
              <li key={entry.key} title={entry.name}>
                <CombatantAvatar combatant={entry.members[0]!} portraits={portraits} size="lg" />
                <span className="sr-only">{entry.name}</span>
              </li>
            ))}
          </ul>
        )}
        <h3 id="encounter-lobby" className="font-serif text-2xl font-semibold text-heading">
          {t.title}
        </h3>
        {(state.brief?.place || difficulty) && (
          <p className="flex flex-wrap items-center justify-center gap-2 text-xs text-fg-muted">
            {state.brief?.place && (
              <span className="flex items-center gap-1">
                <Icon name="map-pin" />
                {state.brief.place}
              </span>
            )}
            {difficulty && (
              <Tag variant={difficulty === 'deadly' ? 'danger' : difficulty === 'high' ? 'warning' : 'neutral'}>
                {formatMessage(t.difficulty, { difficulty: dictionary.encounters.loot.difficulties[difficulty] })}
              </Tag>
            )}
            {ownBand && <Tag variant="gold">{dictionary.ui.houseRule}</Tag>}
          </p>
        )}
        {state.brief?.description && <p className="max-w-prose whitespace-pre-line text-sm text-fg-secondary">{state.brief.description}</p>}
      </header>
      {state.slides.length > 0 && <SlideViewer slides={state.slides} dictionary={dictionary} />}

      <div className="realm-lobby-versus">
        {camp('friend', w.ourSide)}
        <span className="realm-lobby-vs font-serif" aria-label={t.versusLabel}>
          {t.versus}
        </span>
        {camp('foe', w.opponents)}
      </div>
      {hasNeutral && camp('neutral', dictionary.encounters.sides.neutral)}

      <div className="flex flex-col items-center gap-3 pt-2 text-center">
        {isDm ? (
          <div className="flex w-full flex-wrap justify-center gap-3">
            <Button size="lg" shape="octagon" variant="secondary" icon="dices" className="w-full sm:w-auto" busy={busy === 'missing'} disabled={busy !== null || missing.length === 0} onClick={onRollMissing}>
              {t.rollAll}
            </Button>
            <Button size="lg" shape="octagon" variant="primary" icon="swords" className="w-full sm:w-auto" busy={busy === 'turn'} disabled={busy !== null || missing.length > 0} onClick={onStart}>
              {dictionary.encounters.run.startFight}
            </Button>
          </div>
        ) : (
          own.length > 0 && (
            <Button
              size="lg"
              shape="octagon"
              variant="primary"
              icon={ownWaiting.length > 0 ? 'dices' : 'check'}
              className="w-full sm:w-auto sm:min-w-64"
              aria-pressed={ownWaiting.length === 0}
              busy={busy === 'ready'}
              disabled={busy !== null || ownWaiting.length === 0}
              onClick={onReady}
            >
              {t.ready}
            </Button>
          )
        )}
        <p className="text-xs text-fg-muted" aria-live="polite">
          {missing.length > 0 ? formatMessage(isDm ? t.dmWaiting : t.othersWaiting, { count: missing.length }) : isDm ? t.dmReady : t.playerWaiting}
        </p>
      </div>
    </section>
  );
}
