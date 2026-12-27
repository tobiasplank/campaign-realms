/**
 * Compares what other DM roles stored for newcomers with the fights
 * themselves (src/lib/encounters/copyCheck.ts) and says once whose device
 * stored something else. How far this browser has compared is kept on the
 * device, as an id only. Loaded by EventCopier.tsx where a key has changed.
 */
import { getTranslations } from '../../i18n';
import { pageLocale } from '../../i18n/load';
import '../../i18n/parts/encounters';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { checkCopies, type FalseCopies } from '../../lib/encounters/copyCheck';
import { loadEncounterTitles } from '../../lib/encounters/titles';
import { formatMessage } from '../../lib/ui/format';
import { showLastingToast } from '../../lib/ui/toast';
import { isUuid } from '../../lib/validate';

const TOPIC = 'event-copies';
/** What this page has said already; a notice closed without its button comes back with the next page */
let said = '';

const placeKey = (userId: string, campaignId: string) => `realm:copies-compared:${userId}:${campaignId}`;

function readPlace(key: string): string | null {
  try {
    const value = window.localStorage.getItem(key);
    return isUuid(value) ? value : null;
  } catch {
    return null;
  }
}

function storePlace(key: string, place: string | null) {
  if (!place) return;
  try {
    window.localStorage.setItem(key, place);
  } catch (err) {
    // Compared again with the next page
    console.warn('[encounters] Remembering which copies were compared failed:', err);
  }
}

export async function compareCopies(campaignId: string, keys: Pick<CampaignKeys, 'keys'>, identity: Identity): Promise<void> {
  const key = placeKey(identity.userId, campaignId);
  const { place, seen, differing } = await checkCopies(campaignId, keys, identity, readPlace(key));
  storePlace(key, place);
  const about = JSON.stringify([campaignId, differing]);
  if (differing.length === 0 || said === about) return;
  const titles = await loadEncounterTitles(campaignId, identity).catch(() => new Map<string, string>());
  said = about;
  const t = getTranslations(pageLocale()).encounters.run.partly;
  const text = ({ encounterId, author }: FalseCopies) => {
    const title = titles.get(encounterId)?.trim();
    if (author) return title ? formatMessage(t.differs.named, { name: author, title }) : formatMessage(t.differs.unnamed, { name: author });
    return title ? formatMessage(t.differs.namedGone, { title }) : t.differs.unnamedGone;
  };
  // One after the other; only the last button says that all of it was read
  const show = ([first, ...others]: readonly FalseCopies[]) =>
    showLastingToast(text(first), { label: t.understood, run: () => (others.length > 0 ? show(others) : storePlace(key, seen)) }, 'warning', TOPIC);
  show(differing);
}
