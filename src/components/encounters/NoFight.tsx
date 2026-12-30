/** The fight page without a running fight (S1; split from EncountersApp.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9): its painting and the ways on */
import EmptyArt from '../base/EmptyArt';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { historyHref } from './encounterPages';

export default function NoFight({ dictionary, isDm, campaignBase, below = false }: { dictionary: TranslationDictionary; isDm: boolean; campaignBase: string; /** Below the end of a fight, which has the painting: only the ways on */ below?: boolean }) {
  const t = dictionary.encounters.stage.noneRunning;
  if (below)
    return (
      <p className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1">
        <a className="realm-btn" href={`${campaignBase}/encounters`}>
          {t.list}
        </a>
        <a className="realm-btn" href={historyHref(campaignBase)}>
          {dictionary.encounters.history.title}
        </a>
      </p>
    );
  return (
    <EmptyArt
      size="stage"
      art="empty-encounters"
      title={t.title}
      action={
        <a className="realm-btn realm-btn--primary" href={`${campaignBase}/encounters`}>
          {t.list}
        </a>
      }
      more={
        <a className="realm-btn" href={historyHref(campaignBase)}>
          {dictionary.encounters.history.title}
        </a>
      }
    >
      {isDm ? t.dm : t.player}
    </EmptyArt>
  );
}
