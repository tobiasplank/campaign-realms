/** The fight page without a running fight (S1; its back link stands above, in EncountersPage.astro; split from EncountersApp.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9) */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';

export default function NoFight({ t }: { t: TranslationDictionary['encounters'] }) {
  return (
    <p className="text-sm text-fg-muted">{t.stage.noneRunning}</p>
  );
}
