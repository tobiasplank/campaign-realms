/**
 * The history of ended fights (plan 20261215_plan_session_one_feedback.md,
 * S1b), for every member: a list of the campaign's ended fights, and one
 * fight read only with its end screen and log, both from its report. Fights
 * whose report is missing (events evicted before a DM browser wrote it, or a
 * campaign that keeps no reports) show their date only.
 */
import type { CharacterPicture } from './useCharacterPortraits';
import EmptyArt from '../base/EmptyArt';
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { reportState } from '../../lib/encounters/report';
import FightLog, { logCount } from './FightLog';
import EncounterSummary from './EncounterSummary';
import type { FightHistory as History } from './useFightReports';

const FIGHT_PARAM = 'fight';

interface FightHistoryProps {
  dictionary: TranslationDictionary;
  lang: string;
  history: History | null;
  failed: boolean;
  portraits: ReadonlyMap<string, CharacterPicture>;
  listHref: string;
}

function fightFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get(FIGHT_PARAM);
  return value && /^[0-9a-f-]{36}$/.test(value) ? value : null;
}

export default function FightHistory({ dictionary, lang, history, failed, portraits, listHref }: FightHistoryProps) {
  const t = dictionary.encounters.history;
  const summaryTexts = dictionary.encounters.run.summary;
  const [open, setOpenState] = useState<string | null>(fightFromUrl);
  const setOpen = (id: string | null) => {
    setOpenState(id);
    window.history.replaceState(null, '', id ? `${window.location.pathname}?${FIGHT_PARAM}=${id}` : window.location.pathname);
  };
  const date = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }), [lang]);

  if (failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!history) return <Icon name="loader" className="animate-spin text-accent" />;

  const fight = open ? history.fights.find((item) => item.id === open) : undefined;
  const report = fight ? history.reports.get(fight.id) : undefined;
  if (fight) {
    const state = report ? reportState(report) : null;
    return (
      <div className="space-y-4">
        <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline" onClick={() => setOpen(null)}>
          <Icon name="arrow-left" />
          {t.back}
        </button>
        {state ? (
          <>
            <EncounterSummary dictionary={dictionary} lang={lang} state={state} endedAt={fight.endedAt} portraits={portraits} onClose={() => setOpen(null)} past />
            <section className="space-y-2 rounded-xl border border-line-subtle realm-surface p-4" aria-labelledby="fight-log">
              <h2 id="fight-log" className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">
                {formatMessage(dictionary.encounters.attack.logCount, { count: logCount(state) })}
              </h2>
              {logCount(state) > 0 ? (
                <FightLog dictionary={dictionary} lang={lang} state={state} isDm={false} busy={false} portraits={portraits} onResolve={() => undefined} />
              ) : (
                <p className="text-xs text-fg-muted">{dictionary.encounters.stage.noActions}</p>
              )}
            </section>
          </>
        ) : (
          <p className="text-sm text-fg-muted">{t.noReport}</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <a href={listHref} className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
        <Icon name="arrow-left" />
        {dictionary.encounters.stage.toList}
      </a>
      {history.fights.length === 0 ? (
        <EmptyArt size="stage" art="empty-encounters" title={t.emptyPage.title}>
          {t.emptyPage.text}
        </EmptyArt>
      ) : (
        <ul className="space-y-2" aria-label={t.title}>
          {history.fights.map((item) => {
            const stored = history.reports.get(item.id);
            const outcome = stored?.result === 'victory' ? summaryTexts.victory : stored?.result === 'defeat' ? summaryTexts.defeat : summaryTexts.ended;
            return (
              <li key={item.id}>
                <button type="button" className="flex w-full items-center gap-3 rounded-lg border border-line-subtle bg-surface px-4 py-3 text-left hover:bg-surface-hover" onClick={() => setOpen(item.id)}>
                  <Icon name={stored?.result === 'victory' ? 'crown' : stored?.result === 'defeat' ? 'skull' : 'flag'} className="text-accent" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-fg">{stored ? stored.title || dictionary.encounters.run.untitled : t.unknownTitle}</span>
                    <span className="block text-xs text-fg-muted">
                      {stored ? `${outcome} · ${formatMessage(summaryTexts.rounds, { count: stored.rounds })} · ` : ''}
                      {date.format(new Date(item.endedAt))}
                    </span>
                  </span>
                  <Icon name="chevron-right" className="text-fg-muted" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
