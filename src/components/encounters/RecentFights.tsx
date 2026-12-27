/**
 * The last ended fights on the encounters page (plan
 * 20261219_plan_ui_feedback_round.md, 8.2) as cards (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3) with result,
 * rounds and date; "Show all" opens the whole history. Reads the reports
 * only, never writes them (the history page fills in missing ones).
 */
import { useMemo } from 'react';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { reportOutcome, reportSides } from '../../lib/encounters/card';
import { formatMessage } from '../../lib/ui/format';
import FightCard, { FightSides } from './FightCard';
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
  const { dictionary, lang, portraits } = manager;
  const t = dictionary.encounters.history;
  const c = dictionary.encounters.card;
  const { items, dialogs, handOver } = useFightManager(manager);
  const date = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }), [lang]);
  if (!history || history.fights.length === 0) return null;

  return (
    <section className="space-y-3" aria-labelledby="recent-fights">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="recent-fights" className="font-serif text-lg font-bold text-heading">
          {t.recent}
        </h2>
        <a href={historyHref} className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
          {t.showAll}
          <Icon name="chevron-right" />
        </a>
      </div>
      <ul className="realm-fight-grid">
        {history.fights.slice(0, SHOWN).map((fight) => {
          const stored = history.reports.get(fight.id);
          const report = stored?.report;
          const title = pastTitle(dictionary, stored);
          const sides = report && reportSides(report);
          return (
            <li key={fight.id}>
              <FightCard
                dictionary={dictionary}
                status={report ? reportOutcome(report) : null}
                title={title}
                place={report?.place}
                meta={[
                  ...(report ? [formatMessage(report.rounds === 1 ? c.rounds.one : c.rounds.many, { count: report.rounds })] : []),
                  date.format(new Date(fight.endedAt)),
                  ...(report?.edited ? [c.changed] : []),
                ]}
                image={sides?.lead?.image ?? null}
                sides={sides && <FightSides party={sides.party} opponents={sides.opponents} unknown={sides.unknown} portraits={portraits} dictionary={dictionary} />}
                actions={
                  <>
                    <a href={`${historyHref}?fight=${fight.id}`} className="realm-btn realm-btn--secondary realm-btn--sm" aria-label={formatMessage(c.viewNamed, { title })}>
                      <Icon name="eye" />
                      {c.view}
                    </a>
                    <ActionMenu label={formatMessage(dictionary.encounters.pause.menu, { title })} items={items(fight, stored)} />
                  </>
                }
              >
                {manager.isDm && history.unconfirmed.has(fight.id) && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <p className="flex items-center gap-2 text-xs text-warning">
                      <Icon name="warning" className="shrink-0" />
                      {dictionary.encounters.manage.handover.mark}
                    </p>
                    <Button size="sm" variant="primary" icon="heart" onClick={() => handOver(fight, title)}>
                      {dictionary.encounters.manage.handover.open}
                    </Button>
                  </div>
                )}
              </FightCard>
            </li>
          );
        })}
      </ul>
      {dialogs}
    </section>
  );
}
