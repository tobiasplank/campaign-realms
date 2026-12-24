/** The fight page without a running fight (S1; split from EncountersApp.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9) */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';

/** Fight page without a running fight: back to the list (S1) */
export default function NoFight({ t, href }: { t: TranslationDictionary['encounters']; href: string | null }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm text-fg-muted">{t.stage.noneRunning}</p>
      {href && (
        <a className="realm-btn realm-btn--secondary realm-btn--sm" href={href}>
          {t.stage.toList}
        </a>
      )}
    </div>
  );
}
