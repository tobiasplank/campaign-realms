/**
 * The last ended fights on the encounters page (plan
 * 20261219_plan_ui_feedback_round.md, 8.2): one card per fight with result,
 * rounds, date and the player characters who fought, linking to the fight in
 * the history; "Show all" opens the whole history. Reads the reports only,
 * never writes them (the history page fills in missing ones).
 */
import type { CharacterPicture } from './useCharacterPortraits';
import { useMemo } from 'react';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { formatMessage } from '../../lib/ui/format';
import CombatantAvatar from './CombatantAvatar';
import { useFightHistory } from './useFightReports';

const SHOWN = 4;
const AVATARS = 5;

interface Props {
  dictionary: TranslationDictionary;
  lang: string;
  campaignId: string;
  keys: CampaignKeys | null;
  identity: Identity;
  portraits: ReadonlyMap<string, CharacterPicture>;
  historyHref: string;
}

export default function RecentFights({ dictionary, lang, campaignId, keys, identity, portraits, historyHref }: Props) {
  const t = dictionary.encounters.history;
  const summary = dictionary.encounters.run.summary;
  const { history } = useFightHistory(campaignId, keys, identity, false);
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
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-3">
        {history.fights.slice(0, SHOWN).map((fight) => {
          const report = history.reports.get(fight.id);
          const outcome = report?.result === 'victory' ? summary.victory : report?.result === 'defeat' ? summary.defeat : summary.ended;
          const heroes = report?.fighters.filter((item) => item.kind === 'pc').slice(0, AVATARS) ?? [];
          return (
            <li key={fight.id}>
              <a href={`${historyHref}?fight=${fight.id}`} className="flex h-full flex-col gap-2 rounded-xl border border-line-subtle realm-surface p-3 hover:bg-surface-hover">
                <span className="flex items-center gap-2">
                  <Icon name={report?.result === 'victory' ? 'crown' : report?.result === 'defeat' ? 'skull' : 'flag'} className="shrink-0 text-accent" />
                  <span className="min-w-0 truncate text-sm font-semibold text-fg">{report ? report.title || dictionary.encounters.run.untitled : t.unknownTitle}</span>
                </span>
                <span className="text-xs text-fg-muted">
                  {report ? `${outcome} · ${formatMessage(summary.rounds, { count: report.rounds })} · ` : ''}
                  {date.format(new Date(fight.endedAt))}
                </span>
                {heroes.length > 0 && (
                  <span className="flex flex-wrap items-center gap-1">
                    {heroes.map((item) => (
                      <CombatantAvatar key={item.pid} combatant={{ ...item, image: item.image ?? null }} portraits={portraits} size="xs" />
                    ))}
                    <span className="sr-only">{heroes.map((item) => item.name).join(', ')}</span>
                  </span>
                )}
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
