/**
 * The lobby of a running encounter (phase E3), before the first turn:
 * where it happens, the description, the presentation every member pages
 * through on their own, and the sides face to face like a game lobby (G7):
 * every character on its own line with picture and name, equal opponents
 * grouped with their count. Players press "Ready", which rolls their
 * initiative; DM roles may roll for everyone missing and start the fight
 * only once everyone is ready. A header shows the opponents' pictures, the
 * place and the difficulty band; hidden opponents show to players as
 * unknown (they get `playerView`), DM roles see them marked and may reveal them.
 */
import type { CharacterPicture } from './useCharacterPortraits';
import Button from '../base/Button';
import Icon from '../base/Icon';
import Alert from '../base/Alert';
import Artwork from '../base/Artwork';
import { artFor } from '../../lib/art';
import { later } from '../base/Later';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import type { Camp } from '../../lib/encounters/prepared';
import { entryReady, lobbyEntries, lobbySections, type LobbyEntry, type LobbySection } from '../../lib/encounters/lobby';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import SlideViewer from './SlideViewer';
import CombatantAvatar from './CombatantAvatar';
import '../../styles/fight.css';

const FactionHeading = later(() => import('./FactionHeading'));

interface EncounterLobbyProps {
  dictionary: TranslationDictionary;
  state: EncounterState;
  isDm: boolean;
  mine: (item: Combatant) => boolean;
  /** Card portraits of player characters (G1) */
  portraits: ReadonlyMap<string, CharacterPicture>;
  /** The label of the request that runs, if any */
  busy: string | null;
  /** Players: roll the initiative of every own character still missing one */
  onReady: () => void;
  /** DM roles: roll every missing initiative at once (absent players) */
  onRollMissing: () => void;
  /** DM roles: start the first turn; only offered once everyone is ready */
  onStart: () => void;
  /** DM roles: reveal hidden opponents (G7, phase 8) */
  onUnveil: (pids: string[]) => void;
  /** DM roles: reveal a hidden faction with all its members */
  onReveal: (faction: string) => void;
  /** Players: the own characters want to flee, or stay after all (phase 8) */
  onFlee: (on: boolean) => void;
  /** DM roles: answer the wish to flee with a pursuit */
  onPursue: () => void;
  lang: string;
}

export default function EncounterLobby({ dictionary, state, isDm, mine, portraits, busy, onReady, onRollMissing, onStart, onUnveil, onReveal, onFlee, onPursue, lang }: EncounterLobbyProps) {
  const t = dictionary.encounters.lobby;
  const w = dictionary.encounters.wizard;
  const missing = state.combatants.filter((item) => item.initiative === null);
  const own = state.combatants.filter(mine);
  const ownWaiting = own.filter((item) => item.initiative === null);
  const ownCharacters = own.filter((item) => item.kind === 'pc');
  const ownFlee = ownCharacters.length > 0 && ownCharacters.every((item) => item.flees);
  const fleeing = state.combatants.filter((item) => item.flees);
  const fleeNames = new Intl.ListFormat(lang, { type: 'conjunction' }).format(fleeing.map((item) => item.name));
  const hasNeutral = state.combatants.some((item) => item.side === 'neutral');
  /** The opponents' faces for the header: one per group, at most five */
  const faces = lobbyEntries(state.combatants, (item) => item.camp === 'foe').slice(0, 5);
  const painted = artFor('event-combat') !== null;
  const difficulty = state.brief?.difficulty;
  /** Trivial and Beyond High are our own bands (`[LEGAL-3]`) */
  const ownBand = difficulty === 'trivial' || difficulty === 'deadly';

  const fighters = (entries: readonly LobbyEntry[], inline = false) => (
    <ul className={inline ? 'flex flex-wrap gap-x-6 gap-y-3' : 'space-y-3'}>
      {entries.map((entry) => {
        // Keyed by the first member, so a revealed opponent keeps its picture element and plays the reveal
        const first = entry.members[0]!;
        const ready = entryReady(entry);
        const isPc = first.kind === 'pc';
        return (
          <li key={first.pid} className="realm-lobby-fighter flex items-center gap-3" data-waiting={ready ? undefined : 'true'}>
            <CombatantAvatar combatant={first} portraits={portraits} size="md-lg" plain sheetOf={first.name} />
            <span className="flex min-w-0 flex-col gap-1">
              <span className={`break-words font-serif text-lg font-semibold sm:text-2xl ${isPc && mine(first) ? 'text-accent' : 'text-heading'}`}>
                {entry.name}
                {entry.members.length > 1 && <span className="ml-2 whitespace-nowrap text-gold">{formatMessage(t.count, { count: entry.members.length })}</span>}
              </span>
              {isPc && first.flees && (
                <span className="flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-warning">
                  <Icon name="footprints" />
                  {t.wantsToFlee}
                </span>
              )}
              {isDm && first.hidden && !first.faction?.hidden && (
                <span className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                  <span className="flex items-center gap-1 whitespace-nowrap">
                    <Icon name="eye-off" />
                    {t.hiddenUntilTurn}
                  </span>
                  <Button size="sm" variant="secondary" icon="eye" busy={busy === `unveil:${first.pid}`} disabled={busy !== null} onClick={() => onUnveil(entry.members.map((item) => item.pid))}>
                    {dictionary.encounters.run.unveilNow}
                  </Button>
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
  );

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
          fighters(entries)
        )}
      </div>
    );
  };

  /** Fights with factions (plan 20261221/05): one line-up per faction */
  const sections = state.factions.length > 0 ? lobbySections(state) : [];
  const lineUp = (section: LobbySection, inline = false) => (
    <section key={section.key} className="space-y-3">
      <FactionHeading section={section} state={state} dictionary={dictionary} />
      {fighters(section.entries, inline)}
      {isDm && section.faction?.hidden && (
        <Button size="sm" variant="secondary" icon="eye" busy={busy === `reveal:${section.faction.id}`} disabled={busy !== null} onClick={() => onReveal(section.faction!.id)}>
          {dictionary.encounters.factions.reveal}
        </Button>
      )}
    </section>
  );
  const lineUps = (which: Camp) => <div className="space-y-5">{sections.filter((section) => section.camp === which).map((section) => lineUp(section, which === 'neutral'))}</div>;
  const plain = sections.length === 0;

  return (
    <section className="space-y-5" aria-labelledby="encounter-lobby">
      <header className="realm-lobby-hero flex flex-col items-center gap-3 text-center">
        {/* The painted field as a wide stage; the opponents' faces stand at its faded lower edge */}
        <div className="realm-lobby-hero__stage" data-painted={painted ? 'true' : undefined}>
          {painted && <Artwork id="event-combat" sizes="(min-width: 64rem) 64rem, 100vw" className="realm-lobby-hero__art" brush />}
          {faces.length > 0 && (
            <ul className="realm-lobby-hero__faces flex items-center justify-center" aria-label={t.facesLabel}>
              {faces.map((entry) => (
                <li key={entry.members[0]!.pid} title={entry.name}>
                  <CombatantAvatar combatant={entry.members[0]!} portraits={portraits} size="lg" plain />
                  <span className="sr-only">{entry.name}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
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
        {plain ? camp('friend', w.ourSide) : lineUps('friend')}
        <span className="realm-lobby-vs font-serif" aria-label={t.versusLabel}>
          {t.versus}
        </span>
        {plain || !sections.some((section) => section.camp === 'foe') ? camp('foe', w.opponents) : lineUps('foe')}
      </div>
      {plain ? hasNeutral && camp('neutral', dictionary.encounters.sides.neutral) : lineUps('neutral')}

      {isDm && fleeing.length > 0 && (
        <Alert tone="warning">
          <span className="block font-semibold">{formatMessage(t.fleeAsk, { names: fleeNames })}</span>
          <span className="block">{t.fleeHint}</span>
          <span className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" icon="footprints" disabled={busy !== null} onClick={onPursue}>
              {dictionary.encounters.pursuit.startButton}
            </Button>
          </span>
        </Alert>
      )}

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
            <div className="flex w-full flex-wrap justify-center gap-3">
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
              {ownCharacters.length > 0 && (
                <Button size="lg" shape="octagon" variant="secondary" icon={ownFlee ? 'swords' : 'footprints'} className="w-full sm:w-auto" busy={busy === 'flee'} disabled={busy !== null} onClick={() => onFlee(!ownFlee)}>
                  {ownFlee ? t.stay : t.flee}
                </Button>
              )}
            </div>
          )
        )}
        {!isDm && ownFlee && <p className="text-xs text-warning">{t.fleeOwn}</p>}
        <p className="text-xs text-fg-muted" aria-live="polite">
          {missing.length > 0 ? formatMessage(isDm ? t.dmWaiting : t.othersWaiting, { count: missing.length }) : isDm ? t.dmReady : t.playerWaiting}
        </p>
      </div>
    </section>
  );
}
