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
import { useMemo } from 'react';
import type { CharacterPicture } from './useCharacterPortraits';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import { chooseByArrow } from '../../lib/ui/choice-group';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import type { Camp } from '../../lib/encounters/prepared';
import { entryReady, lobbyEntries, lobbySections, stillRolling, stillRollingText, wishCounts, type LobbyEntry, type LobbySection } from '../../lib/encounters/lobby';
import type { FightReader } from '../../lib/encounters/reader';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import SlideViewer from './SlideViewer';
import { isReserved, onTheWay, reservedCombatants } from '../../lib/encounters/arrivals';
import CombatantAvatar from './CombatantAvatar';
import '../../styles/fight.css';
import styles from '../../styles/lobby.late.css?url';

export { styles };

const FactionHeading = later(() => import('./FactionHeading'));

const WISHES = [
  { wish: 'fight', tone: 'font-bold text-gold' },
  { wish: 'flee', tone: 'font-bold text-fg' },
  { wish: 'none', tone: 'text-fg-secondary' },
] as const satisfies readonly { wish: string; tone: string }[];

interface EncounterLobbyProps {
  dictionary: TranslationDictionary;
  state: EncounterState;
  you: FightReader;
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
  /** DM roles: back to the choice between fight and pursuit */
  onReopen: () => void;
  lang: string;
}

export default function EncounterLobby({ dictionary, state: all, you, isDm, mine, portraits, busy, onRoll, onRollMissing, onStart, onUnveil, onReveal, onWish, onFight, onPursue, onReopen, lang }: EncounterLobbyProps) {
  const t = dictionary.encounters.lobby;
  const w = dictionary.encounters.wizard;
  // Whoever comes in a later round stands apart from those the fight begins with
  const state = useMemo(() => (all.combatants.some((item) => item.away) ? { ...all, combatants: all.combatants.filter((item) => !item.away) } : all), [all]);
  const coming = [...onTheWay(all), ...(isDm ? reservedCombatants(all) : [])].flatMap((item) => (item.arrives === null ? [] : [{ item, arrives: item.arrives }])).sort((a, b) => a.arrives - b.arrives);
  const ownLate = coming.filter(({ item }) => mine(item));
  const missing = all.combatants.filter((item) => item.initiative === null);
  const mode = state.lobbyMode;
  const ownCharacters = state.combatants.filter((item) => item.kind === 'pc' && mine(item));
  /** The wish all own characters share; null while none is chosen */
  const ownWish = ownCharacters.length > 0 && ownCharacters.every((item) => item.wish === ownCharacters[0]!.wish) ? ownCharacters[0]!.wish : null;
  const counts = wishCounts(state.combatants);
  const plural = new Intl.PluralRules(lang);
  const pluralOf = (forms: { one: string; other: string }, count: number) => (plural.select(count) === 'one' ? forms.one : forms.other);
  const waiting = stillRolling(all.combatants);
  const foes = state.combatants.filter((item) => item.camp === 'foe');
  const foesRolled = foes.length > 0 && foes.every((item) => item.initiative !== null);
  const hasNeutral = state.combatants.some((item) => item.side === 'neutral');
  const difficulty = state.brief?.difficulty;
  /** Trivial and Beyond High are our own bands (`[LEGAL-3]`) */
  const ownBand = difficulty === 'trivial' || difficulty === 'deadly';

  const fighters = (entries: readonly LobbyEntry[]) => (
    <ul className="realm-lobby-line">
      {entries.map((entry) => {
        // Keyed by the first member, so a revealed opponent keeps its picture element and plays the reveal
        const first = entry.members[0]!;
        const ready = entryReady(entry);
        const isPc = first.kind === 'pc';
        const wish = WISHES.find((item) => item.wish === (first.wish ?? 'none'))!;
        return (
          <li key={first.pid} data-waiting={mode === null || ready ? undefined : 'true'}>
            <CombatantAvatar combatant={first} portraits={portraits} size="lg" plain sheetOf={first.name} />
            <span className="realm-lobby-line__name">
              {entry.name}
              {entry.members.length > 1 && ` ${formatMessage(t.count, { count: entry.members.length })}`}
            </span>
            {isPc && mode === null && <span className={`text-2xs ${wish.tone}`}>{t.wishes[wish.wish]}</span>}
            {mode !== null && (isPc || !ready) && (
              <span className={`text-2xs ${ready ? 'font-bold text-gold' : 'text-fg-secondary'}`}>{ready ? formatMessage(t.initiative, { value: first.initiative ?? '' }) : t.rolling}</span>
            )}
            {isDm && first.hidden && !first.faction?.hidden && (
              <>
                <span className="text-2xs text-fg-secondary">{t.hiddenUntilTurn}</span>
                <Button size="sm" busy={busy === `unveil:${first.pid}`} disabled={busy !== null} onClick={() => onUnveil(entry.members.map((item) => item.pid))}>
                  {dictionary.encounters.run.unveilNow}
                </Button>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );

  const camp = (which: Camp, title: string) => {
    const entries = lobbyEntries(state.combatants, which);
    return (
      <section aria-label={title}>
        {entries.length === 0 ? (
          // Players never learn whether opponents hide; to them the other side is still unknown
          <p className="text-sm text-fg-secondary">{which === 'foe' && !isDm ? t.unknownOpponents : w.nobody}</p>
        ) : (
          fighters(entries)
        )}
      </section>
    );
  };

  /** Fights with factions (plan 20261221/05): one line-up per faction */
  const sections = state.factions.length > 0 ? lobbySections(state) : [];
  const lineUp = (section: LobbySection) => (
    <section key={section.key} className="space-y-3">
      <FactionHeading section={section} state={state} dictionary={dictionary} />
      {fighters(section.entries)}
      {isDm && section.faction?.hidden && (
        <Button size="sm" icon="eye" busy={busy === `reveal:${section.faction.id}`} disabled={busy !== null} onClick={() => onReveal(section.faction!.id)}>
          {dictionary.encounters.factions.reveal}
        </Button>
      )}
    </section>
  );
  const lineUps = (which: Camp) => <div className="space-y-5">{sections.filter((section) => section.camp === which).map((section) => lineUp(section))}</div>;
  const plain = sections.length === 0;

  const wanted = ownCharacters.map((item) => item.pid);
  /** Who of the others wants the same */
  const alsoText = (wish: 'fight' | 'flee') => {
    const names = state.combatants.filter((item) => item.kind === 'pc' && item.wish === wish && !wanted.includes(item.pid)).map((item) => item.name);
    return names.length === 0 ? undefined : formatMessage(pluralOf(t.wishAlso[wish], names.length), { names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(names) });
  };
  const wishes = (
    <>
      <h4 id="lobby-wish" className="realm-fight-heading">
        {t.ask}
      </h4>
      <div role="radiogroup" aria-labelledby="lobby-wish" className="realm-surface realm-list-rule realm-picture-rows">
        {(['fight', 'flee'] as const).map((wish) => {
          const also = alsoText(wish);
          return (
            <div key={wish}>
              <button type="button" role="radio" aria-checked={ownWish === wish} disabled={busy !== null} className="realm-picture-rows__link realm-fight-target" onKeyDown={chooseByArrow} onClick={() => ownWish !== wish && onWish(wish)}>
                <span className="realm-fight-symbol">
                  <Icon name={wish === 'fight' ? 'swords' : 'footprints'} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="realm-picture-rows__name">{t[wish]}</span>
                  {also && <span className="realm-picture-rows__detail">{also}</span>}
                </span>
                <span className="realm-fight-mark" aria-hidden="true">
                  <Icon name="check" />
                </span>
              </button>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-fg-secondary">{t.askHint}</p>
    </>
  );

  const counted = WISHES.filter(({ wish }) => counts[wish] > 0);
  const choice = (
    <>
      <p className="text-sm" aria-live="polite">
        {counted.map(({ wish }, index) => {
          const text = formatMessage(pluralOf(t.wishCounts[wish], counts[wish]), { count: counts[wish] });
          return (
            <span key={wish} className={wish === 'none' ? undefined : 'font-bold'}>
              {text}
              {index < counted.length - 1 ? ', ' : '.'}
            </span>
          );
        })}
      </p>
      <p className="text-xs text-fg-secondary">{t.decideHint}</p>
      <div className="realm-lobby-ways">
        <Button variant="primary" busy={busy === 'lobby:fight'} disabled={busy !== null} onClick={onFight}>
          {t.startFight}
        </Button>
        <Button icon="footprints" disabled={busy !== null} onClick={onPursue}>
          {t.startPursuit}
        </Button>
      </div>
    </>
  );

  const rolls = (
    <>
      <p className="text-sm" aria-live="polite">
        {waiting.length === 0 ? (isDm ? t.allRolled : t.waitForDm) : stillRollingText(waiting, t.stillRolling, you, lang)}
        {isDm && waiting.length > 0 && foesRolled && ` ${t.foesRolled}`}
      </p>
      {isDm ? (
        <>
          <div className="realm-lobby-ways">
            {missing.length > 0 ? (
              <Button variant="primary" icon="dices" busy={busy === 'missing'} disabled={busy !== null} onClick={onRollMissing}>
                {formatMessage(t.rollMissing, { count: missing.length })}
              </Button>
            ) : (
              <Button variant="primary" busy={busy === 'turn'} disabled={busy !== null} onClick={onStart}>
                {t.startRound}
              </Button>
            )}
            <Button icon="undo" busy={busy === 'lobby:open'} disabled={busy !== null} onClick={onReopen}>
              {t.backToChoice}
            </Button>
          </div>
        </>
      ) : (
        [...ownCharacters, ...ownLate.map(({ item }) => item)].some((item) => item.initiative === null) && (
          <div className="realm-lobby-ways">
            <Button variant="primary" icon="dices" disabled={busy !== null} onClick={onRoll}>
              {dictionary.encounters.run.rollInitiative}
            </Button>
          </div>
        )
      )}
    </>
  );

  return (
    <section className="realm-lobby" aria-labelledby="encounter-lobby">
      <h3 id="encounter-lobby" className="sr-only">
        {t.title}
      </h3>
      <div className="realm-lobby__sides realm-on-picture">
        {plain ? camp('friend', w.ourSide) : lineUps('friend')}
        <span className="realm-lobby__versus">{t.versus}</span>
        {plain || !sections.some((section) => section.camp === 'foe') ? camp('foe', w.opponents) : lineUps('foe')}
        {plain ? hasNeutral && camp('neutral', dictionary.encounters.sides.neutral) : lineUps('neutral')}
      </div>

      {coming.length > 0 && (
        <section className="realm-lobby__coming realm-on-picture" aria-labelledby="lobby-coming">
          <h4 id="lobby-coming" className="realm-fight-heading">
            {dictionary.encounters.run.onTheWay}
          </h4>
          <ul className="realm-lobby-line">
            {coming.map(({ item, arrives }) => (
              <li key={item.pid}>
                <CombatantAvatar combatant={item} portraits={portraits} size="lg" plain sheetOf={item.name} />
                <span className="realm-lobby-line__name">{item.name}</span>
                <span className="text-2xs text-fg-secondary">{formatMessage(isDm && isReserved(all, item.pid) ? dictionary.encounters.run.roundSecret : dictionary.encounters.run.arrivesIn, { round: arrives })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="realm-lobby__scene">
        {state.brief?.description && <p className="max-w-prose whitespace-pre-line font-serif text-xl">{state.brief.description}</p>}
        {(state.brief?.place || difficulty) && (
          <p className="realm-lobby__facts">
            {state.brief?.place && (
              <span className="flex items-center gap-1.5">
                <Icon name="map-pin" />
                {state.brief.place}
              </span>
            )}
            {difficulty && <span className={difficulty === 'deadly' ? 'font-bold text-danger' : undefined}>{formatMessage(t.difficulty, { difficulty: dictionary.encounters.loot.difficulties[difficulty] })}</span>}
            {ownBand && <Tag>{dictionary.ui.houseRule}</Tag>}
          </p>
        )}
        {state.slides.length > 0 && <SlideViewer slides={state.slides} dictionary={dictionary} />}
      </div>

      <div className="realm-lobby__choice">
        {mode !== null && <p className="realm-fight-heading">{t.begins[mode]}</p>}
        {mode === null ? isDm ? choice : ownCharacters.length > 0 ? wishes : <p className="text-sm text-fg-secondary">{ownLate[0] ? formatMessage(t.late, { round: ownLate[0].arrives }) : t.watching}</p> : rolls}
      </div>
    </section>
  );
}
