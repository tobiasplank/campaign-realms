/**
 * End screen of an encounter (plan 20261215_plan_encounter_gui.md, G7):
 * result, rounds, defeated, fled and remaining opponents. Loot and XP stay
 * with DM roles until the distribution; what the encounter is worth is never
 * shown as if a character had it already.
 */
import type { CharacterPicture } from './useCharacterPortraits';
import { useMemo, useState, type ReactNode } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import type { FightReader } from '../../lib/encounters/reader';
import { sayTo, type AddressedText } from '../../lib/ui/address';
import { formatMessage } from '../../lib/ui/format';
import { lobbyEntries } from '../../lib/encounters/lobby';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { captorsOf, caughtOf, endedCaught, escapedOf, summarize, summaryPainting, type SummaryCharacter } from '../../lib/encounters/summary';
import Button from '../base/Button';
import ConfirmBar from '../base/ConfirmBar';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import EndPicture from './EndPicture';
import { later } from '../base/Later';
import CombatantAvatar from './CombatantAvatar';
import { useChains } from './useChains';
import '../../styles/fight.css';
import styles from '../../styles/fight.late.css?url';

/** By address, so that the pages of a fight start without them */
export { styles };

// Fights with a pursuit are rarer
const ChaseGroups = later(() => import('./ChaseGroups'));

interface EncounterSummaryProps {
  dictionary: TranslationDictionary;
  lang: string;
  state: EncounterState;
  endedAt: string;
  portraits: ReadonlyMap<string, CharacterPicture>;
  onClose: () => void;
  /** DM roles: opens the distribution with the loot of the defeated opponents */
  onDistribute?: () => void;
  /** DM roles: when the loot was handed out last, on whichever device; null while it wasn't */
  distributedAt?: string | null;
  /** DM roles: nobody hands it out; it stays possible afterwards */
  onSkip?: () => void;
  /** DM roles: when it was skipped; null while it wasn't */
  skippedAt?: string | null;
  busy?: boolean;
  /** Characters level up by XP; otherwise nothing speaks of them */
  xpUsed: boolean;
  /** DM roles: what else the end asks for, a row of its own above the loot */
  extra?: ReactNode;
  /** A fight of the history (S1b): title and result stand at the left, players read no loot line */
  past?: boolean;
  /** A DM role's note on the fight (plan 20261221_plan_next_stage/02, phase 3) */
  note?: string;
  /** A DM role changed title or result afterwards */
  changed?: boolean;
  /** The reader's one character of the fight */
  you: FightReader;
  /** Players: what their characters were given since (EndLoot.tsx) */
  received?: ReactNode;
}

export default function EncounterSummary({ dictionary, lang, state, endedAt, portraits, onClose, onDistribute, distributedAt = null, onSkip, skippedAt = null, busy = false, xpUsed, extra, past = false, note, changed = false, you, received }: EncounterSummaryProps) {
  const t = dictionary.encounters.run.summary;
  const words = xpUsed ? { reward: t.reward, dm: t.lootDm, player: t.lootPlayer } : t.lootAlone;
  const summary = useMemo(() => summarize(state), [state]);
  const number = useMemo(() => new Intl.NumberFormat(lang), [lang]);
  const times = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }), [lang]);
  const [asking, setAsking] = useState(false);
  const said = (list: Combatant[], one: AddressedText, two: AddressedText, many: string) =>
    sayTo(you, (pid) => list.find((item) => item.pid === pid)?.name ?? '', lang)(list.length === 1 ? one : list.length === 2 ? two : many, { names: list.map((item) => item.pid) }, { count: number.format(list.length) });
  /** Without a result the pursuit is what the fight ended with */
  const escaped = summary.result === null ? escapedOf(summary) : [];
  const caught = summary.result === null && endedCaught(summary) ? caughtOf(summary) : [];
  const away = escaped.length > 0 ? said(escaped, t.escapedOne, t.escapedTwo, escaped.every((item) => item.kind === 'pc') ? t.escapedCharacters : t.escapedMany) : caught.length > 0 ? said(caught, t.caughtOne, t.caughtTwo, t.caughtMany) : null;
  const heading = away ?? (summary.result === 'victory' ? t.victory : summary.result === 'defeat' ? t.defeat : summary.partyEscaped ? t.escaped : summary.chase.length > 0 ? t.pursuit : t.draw);
  const chains = useChains(endedCaught(summary) ? captorsOf(summary) : null);
  /** Null while it is open whether the chains fit */
  const painting = chains === null ? null : summaryPainting(summary, chains);

  const name = summary.title || dictionary.encounters.run.untitled;
  const rounds = formatMessage(summary.rounds === 1 ? dictionary.encounters.card.rounds.one : dictionary.encounters.card.rounds.many, { count: number.format(summary.rounds) });
  const ended = new Date(endedAt);
  /** The day is enough here; it never breaks between number and month */
  const time = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', ...(ended.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }).format(ended).replaceAll(' ', '\u00a0');
  const picture = (combatant: Combatant) => <CombatantAvatar combatant={combatant} portraits={portraits} size="sm" plain className="realm-fight-portrait" />;
  /** On their feet with how much is left, where that is known and not all */
  const outcomeText = ({ combatant, outcome }: SummaryCharacter) => {
    const pc = combatant.pc;
    const left = pc && outcome !== 'dead' && outcome !== 'dying' && pc.hp < pc.hpMax ? formatMessage(t.hpLeft, { hp: number.format(pc.hp), hpMax: number.format(pc.hpMax) }) : null;
    return [t.outcome[outcome], left].filter(Boolean).join(', ');
  };
  // Whoever reads for one character finds it first
  const characters = [...summary.characters].sort((a, b) => Number(you.has(b.combatant.pid)) - Number(you.has(a.combatant.pid)));
  // After a pursuit its groups say who got away, unless the character's own line says the same
  const chased = summary.chase.length > 0;
  const chase = summary.chase.filter(({ combatant, end }) => (end.fate || end.side === 'quarry') && !characters.some((item) => item.combatant.pid === combatant.pid && item.outcome === end.fate));
  const opponents = [
    { state: t.foe.defeated, list: summary.defeated },
    ...(chased ? [] : [{ state: t.foe.fled, list: summary.fled }, { state: t.foe.remaining, list: summary.remaining }]),
  ].flatMap(({ state: fate, list }) => lobbyEntries(list, 'foe').map((entry) => ({ entry, fate })));

  const reward = distributedAt ? 'given' : skippedAt ? 'skipped' : 'open';
  const when = (at: string | null) => (at ? times.format(new Date(at)) : '');
  /** Beside the end of a fight the one main button, in the history a quiet one */
  const buttons = (quiet: boolean) =>
    onDistribute &&
    (reward === 'given' && asking ? (
      <ConfirmBar confirm={{ key: 'loot', text: t.confirmAgain, label: t.distributeAgain, run: async () => onDistribute() }} onClose={() => setAsking(false)} cancel={dictionary.ui.cancel} />
    ) : (
      <span className="realm-encounter-summary__ways">
        {onSkip && reward === 'open' && (
          <Button disabled={busy} onClick={onSkip}>
            {t.skip}
          </Button>
        )}
        {reward === 'given' ? (
          <Button busy={busy} onClick={() => setAsking(true)}>
            {t.distributeAgain}
          </Button>
        ) : reward === 'skipped' ? (
          <Button busy={busy} onClick={onDistribute}>
            {t.distributeAfterAll}
          </Button>
        ) : (
          <Button variant={quiet ? 'secondary' : 'primary'} busy={busy} onClick={onDistribute}>
            {t.distribute}
          </Button>
        )}
      </span>
    ));

  return (
    <section aria-labelledby="encounter-summary-title" className="realm-encounter-summary" data-result={summary.result ?? 'none'} data-past={past || undefined}>
      <EndPicture id={painting} />
      <header className="realm-encounter-summary__head realm-on-picture">
        {past ? (
          <>
            <h2 className="realm-encounter-summary__name">{name}</h2>
            <p>{formatMessage(t.pastLine, { time, rounds })}</p>
            <p className="realm-encounter-summary__outcome">
              <b id="encounter-summary-title" className="realm-encounter-summary__title">
                {heading}
              </b>
            </p>
          </>
        ) : (
          <>
            <h2 id="encounter-summary-title" className="realm-encounter-summary__title">
              <span className="sr-only">{t.label}: </span>
              {heading}
            </h2>
            <p>{formatMessage(t.line, { title: name, rounds, time })}</p>
            <Button icon="close" className="realm-btn--icon realm-encounter-summary__close" aria-label={t.close} title={t.close} onClick={onClose} />
          </>
        )}
        {note && <p className="realm-encounter-summary__note">{note}</p>}
        {changed && <p className="text-xs text-fg-secondary">{dictionary.encounters.card.changed}</p>}
      </header>

      <div className="realm-encounter-summary__columns">
        {characters.length > 0 && (
          <section aria-label={t.characters}>
            <ul className="realm-surface realm-list-rule realm-picture-rows realm-encounter-summary__characters">
              {characters.map((character) => (
                <PictureRow
                  key={character.combatant.pid}
                  picture={picture(character.combatant)}
                  name={character.combatant.name}
                  detail={<span className={character.outcome === 'standing' || character.outcome === 'escaped' ? undefined : 'text-warning'}>{outcomeText(character)}</span>}
                />
              ))}
            </ul>
          </section>
        )}
        <div className="space-y-3 empty:hidden">
          {chase.length > 0 && <ChaseGroups dictionary={dictionary} entries={chase} portraits={portraits} />}
          {opponents.length > 0 && (
            <section aria-labelledby="encounter-summary-foes" className="space-y-3">
              <h3 id="encounter-summary-foes" className={`realm-fight-heading ${characters.length > 0 ? 'realm-encounter-summary__narrow' : ''}`}>
                {t.opponents}
              </h3>
              <ul className="realm-surface realm-list-rule realm-picture-rows">
                {opponents.map(({ entry, fate }) => (
                  <PictureRow
                    key={`${fate}:${entry.key}`}
                    picture={picture(entry.members[0]!)}
                    name={entry.members.length > 1 ? formatMessage(t.several, { name: entry.name, count: number.format(entry.members.length) }) : entry.name}
                    detail={fate}
                  />
                ))}
              </ul>
            </section>
          )}
          {extra}
        </div>
      </div>

      {past && onDistribute ? (
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          <li className="flex-wrap">
            <span className="realm-fight-symbol">
              <Icon name="package" />
            </span>
            <span className="min-w-0 flex-1 basis-40">
              <span className="realm-picture-rows__name">{words.reward}</span>
              <span className="realm-picture-rows__detail">{reward === 'given' ? formatMessage(t.distributedAt, { time: when(distributedAt) }) : reward === 'skipped' ? formatMessage(t.skippedAt, { time: when(skippedAt) }) : t.open}</span>
            </span>
            {buttons(true)}
          </li>
        </ul>
      ) : (
        !past && (
          <footer className="realm-encounter-summary__foot">
            {!onDistribute && received ? (
              received
            ) : (
              <p>
                {onDistribute && reward === 'open' && xpUsed && summary.xp ? `${formatMessage(t.worth, { xp: number.format(summary.xp) })} ` : null}
                {reward === 'given'
                  ? formatMessage(t.distributedAt, { time: when(distributedAt) })
                  : reward === 'skipped'
                    ? formatMessage(t.skippedAt, { time: when(skippedAt) })
                    : onDistribute
                      ? words.dm
                      : words.player}
              </p>
            )}
            {buttons(false)}
          </footer>
        )
      )}
    </section>
  );
}
