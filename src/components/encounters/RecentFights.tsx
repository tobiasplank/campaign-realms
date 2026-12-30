/**
 * The last ended fights on the encounters page (plan
 * 20261219_plan_ui_feedback_round.md, 8.2) as rows (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3) with result,
 * rounds and date; "Show all" opens the whole history. Reads the reports
 * only, never writes them (the history page fills in missing ones).
 */
import { useMemo } from 'react';
import ActionMenu from '../base/ActionMenu';
import { reportOutcome, reportSides } from '../../lib/encounters/card';
import { formatMessage } from '../../lib/ui/format';
import FightRow, { FIGHT_LIST } from './FightRow';
import { pastTitle, useFightManager, type FightManagerInput } from './useFightManager';
import type { FightHistory } from './useFightReports';
import '../../styles/fight.css';
import '../../i18n/parts/encounters';

const SHOWN = 4;

interface Props extends FightManagerInput {
  history: FightHistory | null;
  historyHref: string;
}

export default function RecentFights({ history, historyHref, ...manager }: Props) {
  const { dictionary, lang, isDm } = manager;
  const t = dictionary.encounters.history;
  const c = dictionary.encounters.card;
  const { items, dialogs, rewardOf, working } = useFightManager(manager);
  const r = dictionary.encounters.reward;
  const date = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }), [lang]);
  if (!history || history.fights.length === 0) return null;

  return (
    <section className="space-y-3" aria-labelledby="recent-fights">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="recent-fights" className="realm-fight-heading realm-fight-heading--action">
          {t.recent}
        </h2>
        <a href={historyHref} className="realm-btn realm-btn--sm">
          {t.showAll}
        </a>
      </div>
      <ul className={FIGHT_LIST}>
        {history.fights.slice(0, SHOWN).map((fight) => {
          const stored = history.reports.get(fight.id);
          const report = stored?.report;
          const title = pastTitle(dictionary, stored);
          const sides = report && reportSides(report);
          const reward = rewardOf(fight, stored, history.loot.get(fight.id));
          return (
            <FightRow
              key={fight.id}
              dictionary={dictionary}
              status={report ? reportOutcome(report) : null}
              title={title}
              facts={report ? [formatMessage(report.rounds === 1 ? c.rounds.one : c.rounds.many, { count: report.rounds })] : []}
              meta={[date.format(new Date(fight.endedAt)), ...(reward?.state === 'open' ? [r.open] : []), ...(report?.edited ? [c.changed] : [])]}
              image={sides?.lead?.image ?? null}
              href={`${historyHref}?fight=${fight.id}`}
              actions={isDm && <ActionMenu label={formatMessage(dictionary.encounters.pause.menu, { title })} busy={working === fight.id} items={items(fight, stored, history.unconfirmed.has(fight.id), reward)} />}
            />
          );
        })}
      </ul>
      {dialogs}
    </section>
  );
}
