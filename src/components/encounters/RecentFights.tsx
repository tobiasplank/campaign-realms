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
import FightCard, { FightSides, RewardTag } from './FightCard';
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
  const { items, dialogs, rewardOf, distribute, skip, working } = useFightManager(manager);
  const r = dictionary.encounters.reward;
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
          const reward = rewardOf(fight, stored, history.loot.get(fight.id));
          return (
            <li key={fight.id}>
              <FightCard
                dictionary={dictionary}
                status={report ? reportOutcome(report) : null}
                title={title}
                marks={reward?.state === 'open' && <RewardTag dictionary={dictionary} />}
                place={report?.place}
                meta={[
                  ...(report ? [formatMessage(report.rounds === 1 ? c.rounds.one : c.rounds.many, { count: report.rounds })] : []),
                  date.format(new Date(fight.endedAt)),
                  ...(report?.edited ? [c.changed] : []),
                  ...(reward?.state === 'given' || reward?.state === 'skipped' ? [formatMessage(r[reward.state], { time: date.format(new Date(reward.at)) })] : []),
                ]}
                image={sides?.lead?.image ?? null}
                sides={sides && <FightSides party={sides.party} opponents={sides.opponents} unknown={sides.unknown} portraits={portraits} dictionary={dictionary} />}
                actions={
                  <>
                    {reward?.state === 'open' && (
                      <>
                        <Button size="sm" icon="gift" busy={working === fight.id} disabled={working !== null} aria-label={formatMessage(r.distributeNamed, { title })} onClick={() => distribute(fight, stored)}>
                          {r.distribute}
                        </Button>
                        <Button size="sm" variant="secondary" disabled={working !== null} title={r.skipHint} aria-label={formatMessage(r.skipNamed, { title })} onClick={() => skip(fight)}>
                          {r.skipShort}
                        </Button>
                      </>
                    )}
                    <a href={`${historyHref}?fight=${fight.id}`} className="realm-btn realm-btn--secondary realm-btn--sm" aria-label={formatMessage(c.viewNamed, { title })}>
                      <Icon name="eye" />
                      {c.view}
                    </a>
                    <ActionMenu label={formatMessage(dictionary.encounters.pause.menu, { title })} items={items(fight, stored, history.unconfirmed.has(fight.id), reward?.state === 'open' ? null : reward)} />
                  </>
                }
              />
            </li>
          );
        })}
      </ul>
      {dialogs}
    </section>
  );
}
