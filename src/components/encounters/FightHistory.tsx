/**
 * The history of ended fights (plan 20261215_plan_session_one_feedback.md,
 * S1b), for every member: a list of the campaign's ended fights, and one
 * fight read only with its end screen and log, both from its report. Fights
 * whose report is missing (events evicted before a DM browser wrote it, or a
 * campaign that keeps no reports) show their date only.
 */
import EmptyArt from '../base/EmptyArt';
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import { reportOutcome, reportSides } from '../../lib/encounters/card';
import { deleteEncounter, loadBookings, type PastFight } from '../../lib/encounters/pastFights';
import { showToast } from '../../lib/ui/toast';
import { formatMessage } from '../../lib/ui/format';
import { otherHits } from '../../lib/ui/otherHits';
import { NOBODY, readerAmong } from '../../lib/encounters/reader';
import { logCount } from '../../lib/encounters/fightLog';
import { reportState } from '../../lib/encounters/reportState';
import FightLog from './FightLog';
import EncounterSummary from './EncounterSummary';
import OtherHits from '../base/OtherHits';
import SearchField from '../base/SearchField';
import FightRow, { FIGHT_LIST } from './FightRow';
import { pastTitle, useFightManager, type FightManagerInput } from './useFightManager';
import type { FightHistory as History } from './useFightReports';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../styles/fight.css';

/** Of the end screen it shows */
export { styles } from './EncounterSummary';

// Loaded when it is shown (fix plan S8)
const DeleteFightsDialog = later(() => import('./DeleteFightsDialog'));

const FIGHT_PARAM = 'fight';

const KINDS = ['all', 'victory', 'defeat', 'pursuit'] as const;
type Kind = (typeof KINDS)[number];
/** So many fights are seen at a glance */
const FILTER_FROM = 6;

interface FightHistoryProps extends FightManagerInput {
  history: History | null;
  failed: boolean;
  /** The reader's own characters, by id; none for DM roles, who read names */
  own: ReadonlySet<string>;
  xpUsed: boolean;
}

function fightFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get(FIGHT_PARAM);
  return value && /^[0-9a-f-]{36}$/.test(value) ? value : null;
}

export default function FightHistory({ history, failed, own, xpUsed, ...manager }: FightHistoryProps) {
  const { dictionary, lang, portraits } = manager;
  const t = dictionary.encounters.history;
  const m = dictionary.encounters.manage;
  const card = dictionary.encounters.card;
  const { items, dialogs, rewardOf, distribute, skip, working } = useFightManager(manager);
  const r = dictionary.encounters.reward;
  // DM roles choose several fights to delete; null outside of that
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const [asking, setAsking] = useState(false);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [busy, setBusy] = useState(false);
  // Who is missing in the chosen fights, by the names of their reports
  const [missingNames, setMissingNames] = useState<ReadonlyMap<string, string[]>>(new Map());
  const nameMissing = async (id: string) => {
    try {
      const { bookings } = await loadBookings(manager.campaignId, id);
      const fighters = history?.reports.get(id)?.report.fighters ?? [];
      const names = bookings.flatMap((entry) => (entry.state === 'missing' ? [fighters.find((item) => item.characterId === entry.characterId)?.name ?? dictionary.encounters.unknownParticipant] : []));
      setMissingNames((before) => new Map(before).set(id, names));
    } catch (err) {
      console.error('[encounters] Checking the confirmations failed:', err);
    }
  };
  const [open, setOpenState] = useState<string | null>(fightFromUrl);
  const setOpen = (id: string | null) => {
    setOpenState(id);
    window.history.replaceState(null, '', id ? `${window.location.pathname}?${FIGHT_PARAM}=${id}` : window.location.pathname);
  };
  const date = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }), [lang]);
  const day = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }), [lang]);

  if (failed && !history) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!history) return <Icon name="loader" className="animate-spin text-accent" />;

  const fight = open ? history.fights.find((item) => item.id === open) : undefined;
  const report = fight ? history.reports.get(fight.id)?.report : undefined;
  if (fight) {
    const state = report ? reportState(report) : null;
    const stored = history.reports.get(fight.id);
    const reward = rewardOf(fight, stored, history.loot.get(fight.id));
    const you = state ? readerAmong(state.combatants, (id) => own.has(id)) : NOBODY;
    const ways = items(fight, stored, history.unconfirmed.has(fight.id));
    return (
      <div className="realm-past-fight">
        <Button size="sm" icon="arrow-left" className="justify-self-start realm-on-picture" onClick={() => setOpen(null)}>
          {t.back}
        </Button>
        {state ? (
          <>
            <EncounterSummary dictionary={dictionary} lang={lang} state={state} endedAt={fight.endedAt} portraits={portraits} onClose={() => setOpen(null)} note={report?.note} changed={report?.edited !== undefined} you={you} xpUsed={xpUsed} past
              {...(reward ? { onDistribute: () => distribute(fight, stored), onSkip: () => skip(fight), busy: working !== null } : {})}
              distributedAt={reward?.state === 'given' ? reward.at : null}
              skippedAt={reward?.state === 'skipped' ? reward.at : null}
            />
            <section className="space-y-3" aria-labelledby="fight-log">
              <h2 id="fight-log" className="realm-fight-heading realm-fight-heading--action">
                {dictionary.encounters.run.head.happened}
              </h2>
              {logCount(state) > 0 ? (
                <FightLog dictionary={dictionary} lang={lang} state={state} isDm={false} busy={false} you={you} onResolve={() => undefined} />
              ) : (
                <p className="text-sm text-fg-secondary">{dictionary.encounters.stage.noActions}</p>
              )}
            </section>
          </>
        ) : (
          <p className="text-sm text-fg-secondary">{t.noReport}</p>
        )}
        {ways.length > 0 && (
          <div className="realm-past-fight__ways">
            {ways.map((way) => (
              <Button key={way.id} variant={way.tone === 'danger' ? 'danger' : 'secondary'} icon={way.icon} onClick={way.onSelect}>
                {way.label}
              </Button>
            ))}
          </div>
        )}
        {dialogs}
      </div>
    );
  }

  // Left out of a deletion of several: somebody is missing, or nobody can tell (fights from before confirmations)
  const reasonOf = (item: PastFight): string | null => {
    if (!item.tracked) return m.skippedUntracked;
    if (!history.unconfirmed.has(item.id)) return null;
    const names = missingNames.get(item.id);
    return names?.length ? formatMessage(names.length === 1 ? m.skipped.one : m.skipped.many, { names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(names) }) : m.waitingMark;
  };
  const chosen = history.fights.filter((item) => selected?.has(item.id));
  const deletable = chosen.filter((item) => reasonOf(item) === null);
  const toggle = (item: PastFight, on: boolean) => {
    setSelected((before) => {
      const next = new Set(before);
      if (on) next.add(item.id);
      else next.delete(item.id);
      return next;
    });
    if (on && item.tracked && history.unconfirmed.has(item.id)) void nameMissing(item.id);
  };
  const removeSelected = async () => {
    setBusy(true);
    const left = chosen.filter((item) => !deletable.includes(item)).map((item) => pastTitle(dictionary, history.reports.get(item.id)));
    let deleted = 0;
    for (const item of deletable) {
      try {
        if (await deleteEncounter(manager.campaignId, item.id)) deleted++;
        else left.push(pastTitle(dictionary, history.reports.get(item.id)));
      } catch (err) {
        console.error('[encounters] Deleting a fight failed:', err);
        left.push(pastTitle(dictionary, history.reports.get(item.id)));
      }
    }
    setBusy(false);
    setAsking(false);
    setSelected(null);
    if (deleted > 0) showToast(formatMessage(deleted === 1 ? m.deletedCount.one : m.deletedCount.many, { count: deleted }));
    if (left.length > 0) showToast(formatMessage(m.left, { titles: left.join(', ') }), 'warning');
    manager.onChanged();
  };

  const needle = query.trim().toLocaleLowerCase();
  const passes = (item: PastFight, wanted: Kind): boolean => {
    const report = history.reports.get(item.id)?.report;
    if (wanted !== 'all' && (!report || reportOutcome(report) !== wanted)) return false;
    return needle === '' || `${pastTitle(dictionary, history.reports.get(item.id))} ${report?.place ?? ''}`.toLocaleLowerCase().includes(needle);
  };
  // What was chosen to be deleted stays in sight
  const listed = history.fights.filter((item) => selected?.has(item.id) || passes(item, kind));
  const elsewhere = otherHits(query, KINDS.map((value) => ({ value, label: t.kinds[value] })), kind, (wanted) => history.fights.filter((item) => passes(item, wanted)));
  const others = elsewhere && (
    <OtherHits
      dictionary={dictionary}
      query={query}
      chosen={t.kinds[kind]}
      hits={elsewhere}
      onShow={() => setKind(elsewhere.value)}
      onReset={() => {
        setQuery('');
        setKind('all');
      }}
      stage
    />
  );

  return (
    <div className="space-y-4">
      {history.fights.length > FILTER_FROM && (
        <div className="space-y-2">
          <SearchField label={t.search} hideLabel value={query} onChange={setQuery} placeholder={t.search} clearLabel={dictionary.ui.clearSearch} className="max-w-md" />
          <div className="flex flex-wrap gap-x-2" role="group" aria-label={t.kinds.label}>
            {KINDS.map((entry) => (
              <button key={entry} type="button" className="realm-chip" aria-pressed={kind === entry} onClick={() => setKind(entry)}>
                {t.kinds[entry]}
              </button>
            ))}
          </div>
        </div>
      )}
      {manager.isDm && history.fights.length > 1 && !selected && (
        <div className="flex justify-end">
          <Button size="sm" icon="list-checks" onClick={() => setSelected(new Set())}>
            {m.select}
          </Button>
        </div>
      )}
      {selected && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-sm" aria-live="polite">
            {formatMessage(m.selected, { count: selected.size })}
          </strong>
          <span className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setSelected(null)}>
              {m.done}
            </Button>
            <Button size="sm" variant="danger" icon="trash" disabled={deletable.length === 0} onClick={() => setAsking(true)}>
              {m.deleteSelected}
            </Button>
          </span>
        </div>
      )}
      {history.fights.length === 0 ? (
        <EmptyArt size="stage" art="empty-encounters" title={t.emptyPage.title}>
          {t.emptyPage.text}
        </EmptyArt>
      ) : listed.length === 0 ? (
        (others ?? <p className="text-sm text-fg-secondary">{t.noMatches}</p>)
      ) : (
        <ul className={FIGHT_LIST} aria-label={t.title}>
          {listed.map((item) => {
            const stored = history.reports.get(item.id);
            const report = stored?.report;
            const title = pastTitle(dictionary, stored);
            const outcome = report ? reportOutcome(report) : null;
            const reward = rewardOf(item, stored, history.loot.get(item.id));
            const reason = selected?.has(item.id) ? reasonOf(item) : null;
            const choosing = selected !== null;
            const on = selected?.has(item.id) ?? false;
            return (
              <FightRow
                key={item.id}
                dictionary={dictionary}
                status={outcome}
                title={title}
                facts={report ? [formatMessage(report.rounds === 1 ? card.rounds.one : card.rounds.many, { count: report.rounds })] : []}
                meta={[
                  date.format(new Date(item.endedAt)),
                  ...(report?.edited ? [card.changed] : []),
                  ...(reward?.state === 'open' ? [r.open] : reward?.state === 'given' || reward?.state === 'skipped' ? [formatMessage(r[reward.state], { time: day.format(new Date(reward.at)) })] : []),
                  ...(reason ? [<span key="reason" className="text-warning">{reason}</span>] : manager.isDm && history.unconfirmed.has(item.id) ? [m.waitingMark] : []),
                ]}
                image={report ? (reportSides(report).lead?.image ?? null) : null}
                party={report && reportSides(report).party}
                portraits={portraits}
                {...(choosing ? {} : { onOpen: () => setOpen(item.id), opens: 'page' as const })}
                actions={
                  choosing ? (
                    <Checkbox checked={on} hideLabel label={formatMessage(m.selectNamed, { title })} onChange={(next) => toggle(item, next)} />
                  ) : (
                    manager.isDm && <ActionMenu label={formatMessage(dictionary.encounters.pause.menu, { title })} items={items(item, stored, history.unconfirmed.has(item.id), reward)} />
                  )
                }
              />
            );
          })}
        </ul>
      )}
      {listed.length > 0 && others}
      {asking && (
        <DeleteFightsDialog
          dictionary={dictionary}
          count={deletable.length}
          left={chosen.filter((item) => !deletable.includes(item)).map((item) => pastTitle(dictionary, history.reports.get(item.id)))}
          busy={busy}
          onClose={() => setAsking(false)}
          onDelete={() => void removeSelected()}
        />
      )}
      {dialogs}
    </div>
  );
}
