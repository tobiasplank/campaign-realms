/**
 * The lobby of a running encounter (phase E3), before the first turn:
 * where it happens, the description, the presentation every member pages
 * through on their own, and the sides face to face like a game lobby (G7):
 * every character on its own line with picture and name, equal opponents
 * grouped with their count. Players say whether they want to fight or flee;
 * DM roles see the wishes and choose what begins (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 3). Then everyone rolls initiative: players in a window of their own, DM
 * roles may roll for whoever is missing and begin round 1 once all rolls are
 * in. A header shows the opponents' pictures, the place and the difficulty
 * band; hidden opponents show to players as unknown (they get `playerView`),
 * DM roles see them marked and may reveal them.
 */
import type { ReactNode } from 'react';
import type { CharacterPicture } from './useCharacterPortraits';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import Artwork from '../base/Artwork';
import { artFor } from '../../lib/art';
import { later } from '../base/Later';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import type { Camp } from '../../lib/encounters/prepared';
import { entryReady, lobbyEntries, lobbySections, stillRolling, wishCounts, type LobbyEntry, type LobbySection } from '../../lib/encounters/lobby';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { TRACK_SHOWN } from '../../lib/encounters/trackRelease';
import { formatMessage } from '../../lib/ui/format';
import SlideViewer from './SlideViewer';
import CombatantAvatar from './CombatantAvatar';
import '../../styles/fight.css';

const FactionHeading = later(() => import('./FactionHeading'));

const WISHES = [
  { wish: 'flee', icon: 'footprints', tone: 'font-semibold text-warning' },
  { wish: 'fight', icon: 'swords', tone: 'font-semibold text-success' },
  { wish: 'none', icon: 'hourglass', tone: 'text-fg-muted' },
] as const satisfies readonly { wish: string; icon: IconName; tone: string }[];

interface EncounterLobbyProps {
  dictionary: TranslationDictionary;
  state: EncounterState;
  isDm: boolean;
  mine: (item: Combatant) => boolean;
  /** Card portraits of player characters (G1) */
  portraits: ReadonlyMap<string, CharacterPicture>;
  /** The label of the request that runs, if any */
  busy: string | null;
  /** Players: open the window that rolls the initiative of their own characters */
  onRoll: () => void;
  /** DM roles: roll every missing initiative at once (absent players) */
  onRollMissing: () => void;
  /** DM roles: start the first turn; only offered once everyone has rolled */
  onStart: () => void;
  /** DM roles: reveal hidden opponents (G7, phase 8) */
  onUnveil: (pids: string[]) => void;
  /** DM roles: reveal a hidden faction with all its members */
  onReveal: (faction: string) => void;
  /** Players: the own characters want to flee or to fight */
  onWish: (wish: 'flee' | 'fight') => void;
  /** DM roles: a fight begins; everyone rolls initiative */
  onFight: () => void;
  /** DM roles: a pursuit begins, its set-up opens */
  onPursue: () => void;
  /** DM roles: the simple pursuit's form, instead of the choice, until phase 4 of plan 05 */
  pursuitForm: ReactNode;
  /** DM roles: back to the choice between fight and pursuit */
  onReopen: () => void;
  lang: string;
}

export default function EncounterLobby({ dictionary, state, isDm, mine, portraits, busy, onRoll, onRollMissing, onStart, onUnveil, onReveal, onWish, onFight, onPursue, pursuitForm, onReopen, lang }: EncounterLobbyProps) {
  const t = dictionary.encounters.lobby;
  const w = dictionary.encounters.wizard;
  const missing = state.combatants.filter((item) => item.initiative === null);
  const mode = state.lobbyMode;
  const ownCharacters = state.combatants.filter((item) => item.kind === 'pc' && mine(item));
  /** The wish all own characters share; null while none is chosen */
  const ownWish = ownCharacters.length > 0 && ownCharacters.every((item) => item.wish === ownCharacters[0]!.wish) ? ownCharacters[0]!.wish : null;
  const counts = wishCounts(state.combatants);
  const plural = new Intl.PluralRules(lang);
  const pluralOf = (forms: { one: string; other: string }, count: number) => (plural.select(count) === 'one' ? forms.one : forms.other);
  const waitingNames = stillRolling(state.combatants);
  const waitingText = formatMessage(pluralOf(t.stillRolling, waitingNames.length), { names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(waitingNames) });
  const foes = state.combatants.filter((item) => item.camp === 'foe');
  const foesRolled = foes.length > 0 && foes.every((item) => item.initiative !== null);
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
        const wish = WISHES.find((item) => item.wish === (first.wish ?? 'none'))!;
        return (
          <li key={first.pid} className="realm-lobby-fighter flex items-center gap-3" data-waiting={mode === null || ready ? undefined : 'true'}>
            <CombatantAvatar combatant={first} portraits={portraits} size="md-lg" plain sheetOf={first.name} />
            <span className="flex min-w-0 flex-col gap-1">
              <span className={`break-words font-serif text-lg font-semibold sm:text-2xl ${isPc && mine(first) ? 'text-accent' : 'text-heading'}`}>
                {entry.name}
                {entry.members.length > 1 && <span className="ml-2 whitespace-nowrap text-gold">{formatMessage(t.count, { count: entry.members.length })}</span>}
              </span>
              {isPc && mode === null && (
                <span className={`flex items-center gap-1 whitespace-nowrap text-xs ${wish.tone}`}>
                  <Icon name={wish.icon} />
                  {t.wishes[wish.wish]}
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
              {mode !== null &&
                (isPc || !ready) &&
                (ready ? (
                  <span className="flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-success">
                    <Icon name="check" />
                    {formatMessage(t.initiative, { value: first.initiative ?? '' })}
                  </span>
                ) : (
                  <span className="flex items-center gap-1 whitespace-nowrap text-xs text-warning">
                    <Icon name="hourglass" />
                    {t.rolling}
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

  /** Buttons side by side, on phones one below the other */
  const big = { size: 'lg', shape: 'octagon', className: 'w-full sm:w-auto' } as const;
  const buttons = 'flex w-full flex-wrap justify-center gap-3';

  const wishes = (
    <>
      <p id="lobby-wish" className="font-serif text-xl font-semibold text-heading">
        {t.ask}
      </p>
      <div role="group" aria-labelledby="lobby-wish" className={buttons}>
        <Button {...big} variant={ownWish === 'fight' ? 'primary' : 'secondary'} icon="swords" aria-pressed={ownWish === 'fight'} busy={busy === 'wish:fight'} disabled={busy !== null} onClick={() => onWish('fight')}>
          {t.fight}
        </Button>
        <Button {...big} variant={ownWish === 'flee' ? 'primary' : 'secondary'} icon="footprints" aria-pressed={ownWish === 'flee'} busy={busy === 'wish:flee'} disabled={busy !== null} onClick={() => onWish('flee')}>
          {t.flee}
        </Button>
      </div>
      <p className="text-xs text-fg-muted">{t.askHint}</p>
    </>
  );

  const counted = WISHES.filter(({ wish }) => counts[wish] > 0);
  const choice = (
    <>
      <p className="text-sm text-fg-secondary" aria-live="polite">
        {counted.map(({ wish }, index) => {
          const [before = '', after = ''] = pluralOf(t.wishCounts[wish], counts[wish]).split('{count}');
          return (
            <span key={wish}>
              {before}
              <strong className="text-fg">{counts[wish]}</strong>
              {after}
              {index < counted.length - 1 ? ', ' : '. '}
            </span>
          );
        })}
        {t.decide}
      </p>
      <div className={buttons}>
        <Button {...big} variant="secondary" icon="swords" busy={busy === 'lobby:fight'} disabled={busy !== null} onClick={onFight}>
          {t.startFight}
        </Button>
        <Button {...big} variant="secondary" icon="footprints" disabled={busy !== null} onClick={onPursue}>
          {t.startPursuit}
        </Button>
      </div>
      {/* The simple pursuit online until phase 4 has no initiative */}
      <p className="text-xs text-fg-muted">{TRACK_SHOWN ? t.decideHint : t.decideHintFight}</p>
    </>
  );

  const rolls = (
    <>
      <p className="text-sm text-fg-secondary" aria-live="polite">
        {waitingNames.length === 0 ? (isDm ? t.allRolled : t.waitForDm) : waitingText}
        {isDm && waitingNames.length > 0 && foesRolled && ` ${t.foesRolled}`}
      </p>
      {isDm ? (
        <>
          <div className={buttons}>
            <Button {...big} variant="secondary" icon="dices" busy={busy === 'missing'} disabled={busy !== null || missing.length === 0} onClick={onRollMissing}>
              {formatMessage(t.rollMissing, { count: missing.length })}
            </Button>
            <Button {...big} variant="primary" icon="chevron-right" busy={busy === 'turn'} disabled={busy !== null || missing.length > 0} onClick={onStart}>
              {t.startRound}
            </Button>
          </div>
          <Button size="sm" variant="ghost" icon="undo" busy={busy === 'lobby:open'} disabled={busy !== null} onClick={onReopen}>
            {t.backToChoice}
          </Button>
        </>
      ) : (
        ownCharacters.some((item) => item.initiative === null) && (
          <Button {...big} variant="primary" icon="dices" disabled={busy !== null} onClick={onRoll}>
            {dictionary.encounters.run.rollInitiative}
          </Button>
        )
      )}
    </>
  );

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

      <div className="flex flex-col items-center gap-3 pt-2 text-center">
        {mode !== null && (
          <p className="flex items-center gap-2 font-serif text-xl font-semibold text-heading">
            <Icon name={mode === 'fight' ? 'swords' : 'footprints'} className="shrink-0 text-accent" />
            {t.begins[mode]}
          </p>
        )}
        {mode === null ? (isDm ? pursuitForm ? <div className="w-full max-w-2xl text-left">{pursuitForm}</div> : choice : ownCharacters.length > 0 ? wishes : <p className="text-sm text-fg-secondary">{t.watching}</p>) : rolls}
      </div>
    </section>
  );
}
