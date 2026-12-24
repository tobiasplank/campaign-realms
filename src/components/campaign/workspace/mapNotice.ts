/**
 * Tells DM roles what the background work could not bring in line on maps
 * players see (plan 09): places that are hidden and still stand there, with a
 * way out, places the map has no room for, and maps or hidden parts that can't be opened.
 * A notice is told once per tab and again when it names other places; it goes
 * away by itself when it is no longer true.
 */
import { getTranslations } from '../../../i18n';
import { pageLocale } from '../../../i18n/load';
import '../../../i18n/parts/campaign';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import { MAP_LIMITS } from '../../../lib/maps/map';
import { removeHiddenMarks, type MapProblem, type MarkedTarget } from '../../../lib/maps/marksStore';
import { formatMessage } from '../../../lib/ui/format';
import { dismissToast, showLastingToast, showToast } from '../../../lib/ui/toast';
import { loadWorldNodes } from '../../../lib/world';

/** Names written out; more are counted */
const NAMES_SHOWN = 5;
const storageKey = (campaignId: string) => `realm:map-problems:${campaignId}`;

function readTold(campaignId: string): Set<string> {
  try {
    return new Set(window.sessionStorage.getItem(storageKey(campaignId))?.split(' ').filter(Boolean));
  } catch {
    // Storage unavailable: told again on the next page
    return new Set();
  }
}

function storeTold(campaignId: string, told: readonly string[]): void {
  try {
    if (told.length > 0) window.sessionStorage.setItem(storageKey(campaignId), told.join(' '));
    else window.sessionStorage.removeItem(storageKey(campaignId));
  } catch {
    // As above
  }
}

type Topic = 'closed' | 'part' | 'seen' | 'locked' | 'waiting';
/** One notice about one map, and what it names: it is told anew when that changes */
interface Notice {
  problem: MapProblem;
  topic: Topic;
  targets: readonly MarkedTarget[];
}

function noticesOf(problem: MapProblem): Notice[] {
  const { title, secretLocked, seen, waiting } = problem;
  if (title === null) return [{ problem, topic: secretLocked ? 'part' : 'closed', targets: [] }];
  return [
    ...(seen.length > 0 ? [{ problem, topic: 'seen' as const, targets: seen }] : secretLocked ? [{ problem, topic: 'locked' as const, targets: [] }] : []),
    ...(waiting.length > 0 ? [{ problem, topic: 'waiting' as const, targets: waiting }] : []),
  ];
}

const topicOf = ({ problem, topic }: Notice) => `map:${problem.id}:${topic}`;
const keyOf = (notice: Notice) => [topicOf(notice), ...notice.targets.map(({ id }) => id).sort()].join('/');

export async function tellMapProblems(campaignId: string, problems: readonly MapProblem[], keys: CampaignKeys, identity: Identity): Promise<void> {
  const told = readTold(campaignId);
  const notices = problems.flatMap(noticesOf);
  const topics = new Set(notices.map(topicOf));
  for (const key of told) {
    const topic = key.split('/')[0];
    if (!topics.has(topic)) dismissToast(topic);
  }
  storeTold(campaignId, notices.map(keyOf));
  const untold = notices.filter((notice) => !told.has(keyOf(notice)));
  if (untold.length === 0) return;

  const locale = pageLocale();
  const t = getTranslations(locale).mapNotices;
  const nodes = untold.some(({ targets }) => targets.some(({ kind }) => kind === 'place')) ? await loadWorldNodes(campaignId, keys, identity).catch(() => []) : [];
  const savedOn = (at: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(new Date(at));
  const nameOf = ({ id, name }: MarkedTarget) => name ?? nodes.find((node) => node.id === id)?.payload.title;
  const namesOf = (targets: readonly MarkedTarget[]) => {
    const names = targets.slice(0, NAMES_SHOWN).map((target) => {
      const name = nameOf(target);
      return name ? formatMessage(t.name, { name }) : t.unnamed;
    });
    const more = targets.length - names.length;
    return new Intl.ListFormat(locale, { type: 'conjunction' }).format(more > 0 ? [...names, formatMessage(t.more, { count: more })] : names);
  };

  const remove = (id: string, title: string) => {
    removeHiddenMarks(campaignId, id, keys, identity).then(
      () => showToast(formatMessage(t.removed, { title })),
      (err: unknown) => {
        console.error('[maps] Taking hidden places off a map failed:', err instanceof Error ? err.name : 'unknown');
        showToast(formatMessage(t.removeFailed, { title }), 'danger', 0);
      },
    );
  };

  for (const notice of untold) {
    const { problem, topic, targets } = notice;
    const title = problem.title ?? '';
    const text = {
      closed: () => formatMessage(t.closed, { date: savedOn(problem.savedAt) }),
      part: () => formatMessage(t.part, { date: savedOn(problem.savedAt) }),
      seen: () => formatMessage(t.seen, { title, places: namesOf(targets) }),
      locked: () => formatMessage(t.locked, { title }),
      waiting: () => formatMessage(t.full, { title, places: namesOf(targets), max: MAP_LIMITS.places }),
    }[topic]();
    const action = topic === 'seen' ? { label: t.remove, run: () => remove(problem.id, title) } : null;
    showLastingToast(text, action, topic === 'closed' ? 'danger' : 'warning', topicOf(notice));
  }
}
