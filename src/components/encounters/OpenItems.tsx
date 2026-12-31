/**
 * What is still open in a fight, before it is paused or ended (PauseDialog.tsx,
 * SessionEndDialog.tsx). Without the styles of the fight, so the pages of a
 * campaign that can end a session don't load them.
 */
import Icon, { type IconName } from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/campaign';
import '../../i18n/parts/encounters';
import { openItems } from '../../lib/encounters/pause';
import type { EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';

const ICONS: Record<ReturnType<typeof openItems>[number]['kind'], IconName> = { damage: 'dices', save: 'shield', concentration: 'sparkles', decide: 'circle-help' };

/** One line each; nothing when all is done */
export default function OpenItems({ state, dictionary }: { state: EncounterState; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters.pause;
  const open = openItems(state);
  if (open.length === 0) return null;
  const nameOf = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name || dictionary.cockpitChat.encounter.someone;
  return (
    <section className="space-y-2">
      <h3 className="font-serif text-xl font-medium text-fg">{t.openTitle}</h3>
      <ul className="realm-surface realm-list-rule">
        {open.map((item) => (
          <li key={`${item.kind}:${item.pid}`} className="flex min-h-12 items-center gap-3 px-3 py-1">
            <Icon name={ICONS[item.kind]} className="shrink-0 text-xl text-fg-secondary" />
            <span className="min-w-0 flex-1">{formatMessage(t.open[item.kind], { name: nameOf(item.pid) })}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-fg-secondary">{t.openHint}</p>
    </section>
  );
}
