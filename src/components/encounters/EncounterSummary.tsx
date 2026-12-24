/**
 * End screen of an encounter (plan 20261215_plan_encounter_gui.md, G7):
 * result, rounds, XP in total and per character, defeated, fled and
 * remaining opponents. Loot stays with DM roles until the distribution
 * ("To distribution"); players only learn that it follows.
 */
import type { CharacterPicture } from './useCharacterPortraits';
import { useCallback, useMemo, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { formatMessage } from '../../lib/ui/format';
import { lobbyEntries } from '../../lib/encounters/lobby';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { captorsOf, caughtOf, endedCaught, escapedOf, summarize, summaryPainting } from '../../lib/encounters/summary';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import Artwork from '../base/Artwork';
import { later } from '../base/Later';
import CombatantAvatar from './CombatantAvatar';
import { useChains } from './useChains';
import '../../styles/fight.css';

// Fights with a pursuit are rarer
const ChaseGroups = later(() => import('./ChaseGroups'));

const MARK_PREFIX = 'realm:encounter-end:';
type EndMark = 'closed' | 'distributed';

function readMarks(encounterId: string): Set<EndMark> {
  try {
    const value = window.localStorage.getItem(MARK_PREFIX + encounterId) ?? '';
    return new Set(value.split(',').filter((mark): mark is EndMark => mark === 'closed' || mark === 'distributed'));
  } catch {
    return new Set();
  }
}

/** Remembers on this device what was done with an encounter's end screen */
export function addEndMark(encounterId: string, mark: EndMark): Set<EndMark> {
  const next = new Set(readMarks(encounterId)).add(mark);
  try {
    window.localStorage.setItem(MARK_PREFIX + encounterId, [...next].join(','));
  } catch (err) {
    console.error('[encounters] Storing the end screen mark failed:', err);
  }
  return next;
}

/**
 * What this browser did with an end screen: closed it, opened the
 * distribution. Kept on the device only; the end screen of another
 * encounter starts fresh.
 */
export function useEndMarks(encounterId: string | null) {
  const [marks, setMarks] = useState<{ id: string | null; set: Set<EndMark> }>(() => ({ id: encounterId, set: encounterId ? readMarks(encounterId) : new Set() }));
  const current = marks.id === encounterId ? marks.set : encounterId ? readMarks(encounterId) : new Set<EndMark>();
  if (marks.id !== encounterId) setMarks({ id: encounterId, set: current });
  const add = useCallback(
    (mark: EndMark) => {
      if (encounterId) setMarks({ id: encounterId, set: addEndMark(encounterId, mark) });
    },
    [encounterId],
  );
  return { closed: current.has('closed'), distributed: current.has('distributed'), add };
}

interface EncounterSummaryProps {
  dictionary: TranslationDictionary;
  lang: string;
  state: EncounterState;
  endedAt: string;
  portraits: ReadonlyMap<string, CharacterPicture>;
  onClose: () => void;
  /** DM roles: opens the distribution with the loot of the defeated opponents */
  onDistribute?: () => void;
  /** This browser opened the distribution for this encounter before */
  distributed?: boolean;
  busy?: boolean;
  /** A fight of the history (S1b): no loot line */
  past?: boolean;
  /** A DM role's note on the fight (plan 20261221_plan_next_stage/02, phase 3) */
  note?: string;
  /** A DM role changed title or result afterwards */
  changed?: boolean;
}

export default function EncounterSummary({ dictionary, lang, state, endedAt, portraits, onClose, onDistribute, distributed = false, busy = false, past = false, note, changed = false }: EncounterSummaryProps) {
  const t = dictionary.encounters.run.summary;
  const summary = useMemo(() => summarize(state), [state]);
  const number = useMemo(() => new Intl.NumberFormat(lang), [lang]);
  const time = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(endedAt)), [lang, endedAt]);
  const said = (list: Combatant[], one: string, two: string, many: string) =>
    formatMessage(list.length === 1 ? one : list.length === 2 ? two : many, { count: number.format(list.length), names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(list.map((item) => item.name)) });
  /** Without a result the pursuit is what the fight ended with */
  const escaped = summary.result === null ? escapedOf(summary) : [];
  const caught = summary.result === null && endedCaught(summary) ? caughtOf(summary) : [];
  const away = escaped.length > 0 ? said(escaped, t.escapedOne, t.escapedTwo, t.escapedMany) : caught.length > 0 ? said(caught, t.caughtOne, t.caughtTwo, t.caughtMany) : null;
  const heading = away ?? (summary.result === 'victory' ? t.victory : summary.result === 'defeat' ? t.defeat : summary.partyEscaped ? t.escaped : summary.chase.length > 0 ? t.pursuit : t.draw);
  const icon = summary.result === 'victory' ? 'crown' : summary.result === 'defeat' ? 'skull' : caught.length > 0 ? 'lock' : summary.partyEscaped || away || summary.chase.length > 0 ? 'footprints' : 'handshake';
  const chains = useChains(endedCaught(summary) ? captorsOf(summary) : null);
  /** Null while it is open whether the chains fit */
  const painting = chains === null ? null : summaryPainting(summary, chains);

  const opponents = (title: string, list: Combatant[]) => (
    <section className="min-w-0 space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{title}</h3>
      {list.length === 0 ? (
        <p className="text-xs text-fg-faint">{t.none}</p>
      ) : (
        <ul className="space-y-1.5">
          {lobbyEntries(list, 'foe').map((entry) => (
            <li key={entry.key} className="flex items-center gap-2">
              <CombatantAvatar combatant={entry.members[0]!} portraits={portraits} size="sm" />
              <span className="min-w-0 truncate text-sm text-fg">{entry.name}</span>
              {entry.members.length > 1 && <span className="text-xs text-fg-muted">{formatMessage(dictionary.encounters.lobby.count, { count: entry.members.length })}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <section aria-labelledby="encounter-summary-title" className="realm-encounter-summary rounded-xl border border-line-gold realm-surface" data-result={summary.result ?? 'none'}>
      <Button variant="secondary" size="sm" icon="close" className="realm-encounter-summary__close" aria-label={t.close} title={t.close} onClick={onClose} />
      <div className="realm-encounter-summary__picture" data-art={painting ?? undefined}>
        {painting && <Artwork id={painting} sizes="(min-width: 80rem) 72rem, 100vw" eager />}
      </div>
      <header className="realm-encounter-summary__head">
        <span className="realm-encounter-summary__seal" aria-hidden="true">
          <Icon name={icon} />
        </span>
        <h2 id="encounter-summary-title" className="realm-encounter-summary__title">
          <span className="sr-only">{t.label}: </span>
          {heading}
        </h2>
        <p className="text-sm text-fg-secondary">
          {summary.title || dictionary.encounters.run.untitled} · {formatMessage(t.endedAt, { time })}
        </p>
        {changed && <p className="text-xs text-fg-muted">{dictionary.encounters.card.changed}</p>}
      </header>

      <div className="space-y-5 px-4 pb-4 sm:px-6 sm:pb-6">
      {note && <p className="mx-auto max-w-prose whitespace-pre-line break-words text-center text-sm text-fg">{note}</p>}
      <p className="flex flex-wrap justify-center gap-2 text-sm">
        <span className="rounded-md border border-line-subtle bg-surface-sunken px-2.5 py-1 text-fg">{formatMessage(t.rounds, { count: number.format(summary.rounds) })}</span>
        {summary.xp !== null && <span className="rounded-md border border-line-gold bg-surface-sunken px-2.5 py-1 font-semibold text-gold">{formatMessage(t.xpTotal, { xp: number.format(summary.xp) })}</span>}
      </p>

      {summary.chase.length > 0 && <ChaseGroups dictionary={dictionary} entries={summary.chase} portraits={portraits} />}

      {summary.characters.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{t.characters}</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {summary.characters.map(({ combatant, outcome, xp }) => (
              <li key={combatant.pid} className="flex items-center gap-3 rounded-lg border border-line-subtle bg-surface-sunken px-3 py-2">
                <CombatantAvatar combatant={combatant} portraits={portraits} size="md" sheetOf={combatant.name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-fg">{combatant.name}</p>
                  <p className={`text-xs ${outcome === 'standing' || outcome === 'escaped' ? 'text-fg-secondary' : 'text-warning'}`}>{t.outcome[outcome]}</p>
                </div>
                {xp !== null && <span className="shrink-0 text-sm font-semibold text-gold">{formatMessage(t.xpEach, { xp: number.format(xp) })}</span>}
              </li>
            ))}
          </ul>
          {summary.xp === null && <p className="text-xs text-fg-muted">{t.xpOpen}</p>}
        </section>
      )}

      <div className="grid gap-4 empty:hidden sm:grid-cols-3">
        {/* After a pursuit its groups say who got away */}
        {(summary.chase.length === 0 || summary.defeated.length > 0) && opponents(t.defeated, summary.defeated)}
        {summary.chase.length === 0 && opponents(t.fled, summary.fled)}
        {summary.chase.length === 0 && opponents(t.remaining, summary.remaining)}
      </div>

      {!past && (
      <footer className="flex flex-wrap items-center gap-3 border-t border-line-subtle pt-4">
        <p className="flex min-w-0 flex-1 items-center gap-2 text-xs text-fg-muted">
          <Icon name="package" />
          {onDistribute ? t.lootDm : t.lootPlayer}
        </p>
        {onDistribute &&
          (distributed ? (
            <ConfirmButton variant="secondary" icon="package" confirmLabel={t.confirmAgain} busy={busy} onConfirm={onDistribute}>
              {t.distributeAgain}
            </ConfirmButton>
          ) : (
            <Button variant="primary" icon="package" busy={busy} onClick={onDistribute}>
              {t.distribute}
            </Button>
          ))}
      </footer>
      )}
      </div>
    </section>
  );
}
