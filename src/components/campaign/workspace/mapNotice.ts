/**
 * Tells DM roles of maps on which a hidden place may still be seen (plan 09):
 * the background work could not bring them in line. Once per map and tab, and
 * again when a map failed anew after it was fine.
 */
import { getTranslations } from '../../../i18n';
import { pageLocale } from '../../../i18n/load';
import '../../../i18n/parts/campaign';
import type { MapProblem } from '../../../lib/maps/marksStore';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';

const keyOf = (campaignId: string) => `realm:map-problems:${campaignId}`;

function readTold(campaignId: string): string[] {
  try {
    return window.sessionStorage.getItem(keyOf(campaignId))?.split(' ') ?? [];
  } catch {
    // Storage unavailable: told again on the next page
    return [];
  }
}

export function tellMapProblems(campaignId: string, problems: readonly MapProblem[]): void {
  const told = readTold(campaignId);
  const locale = pageLocale();
  const t = getTranslations(locale).mapNotices;
  for (const { id, title, savedAt } of problems) {
    if (told.includes(id)) continue;
    const date = savedAt ? new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(savedAt)) : '';
    // Stays until it is closed: someone has to look at the map
    showToast(title === null ? formatMessage(t.locked, { date }) : formatMessage(t.marksStayed, { title }), 'danger', 0);
  }
  try {
    if (problems.length > 0) window.sessionStorage.setItem(keyOf(campaignId), problems.map(({ id }) => id).join(' '));
    else window.sessionStorage.removeItem(keyOf(campaignId));
  } catch {
    // As above
  }
}
