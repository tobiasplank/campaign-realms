/**
 * Compares what other DM roles stored for newcomers with the fights
 * themselves (src/lib/encounters/copyCheck.ts) and says once whose device
 * stored something else. How far this browser has compared is kept on the
 * device, as an id only. A case that has to wait for storage is found again
 * with every page and said again with the next visit. Loaded by EventCopier.tsx where a key has changed.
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

/** What was read during this visit: ids of copies, and whether the storage was full */
const readKey = (userId: string, campaignId: string) => `realm:copies-read:${userId}:${campaignId}`;
const caseOf = ({ copyId, full }: FalseCopies) => (full ? `${copyId}+` : copyId);

function readCases(key: string): string[] {
  try {
    return window.sessionStorage.getItem(key)?.split(' ') ?? [];
  } catch {
    return [];
  }
}

function storeCases(key: string, cases: readonly string[]) {
  try {
    window.sessionStorage.setItem(key, cases.join(' '));
  } catch (err) {
    // Said again with the next page
    console.warn('[encounters] Remembering which notices were read failed:', err);
  }
}

export async function compareCopies(campaignId: string, keys: Pick<CampaignKeys, 'keys'>, identity: Identity): Promise<void> {
  const key = placeKey(identity.userId, campaignId);
  const readsKey = readKey(identity.userId, campaignId);
  const { place, seen, differing: found } = await checkCopies(campaignId, keys, identity, readPlace(key));
  storePlace(key, place);
  const earlier = readCases(readsKey);
  const differing = found.filter((item) => !earlier.includes(caseOf(item)));
  const about = JSON.stringify([campaignId, differing]);
  if (differing.length === 0 || said === about) return;
  const titles = await loadEncounterTitles(campaignId, identity).catch(() => new Map<string, string>());
  said = about;
  const t = getTranslations(pageLocale()).encounters.run.partly;
  const text = ({ encounterId, author, full }: FalseCopies) => {
    const title = titles.get(encounterId)?.trim();
    const texts = full ? t.differsFull : t.differs;
    if (author) return title ? formatMessage(texts.named, { name: author, title }) : formatMessage(texts.unnamed, { name: author });
    return title ? formatMessage(texts.namedGone, { title }) : texts.unnamedGone;
  };
  const understood = () => {
    storePlace(key, seen);
    storeCases(readsKey, found.map(caseOf));
  };
  // One after the other; only the last button says that all of it was read
  const show = ([first, ...others]: readonly FalseCopies[]) =>
    showLastingToast(text(first), { label: t.understood, run: () => (others.length > 0 ? show(others) : understood()) }, 'warning', TOPIC);
  show(differing);
}
