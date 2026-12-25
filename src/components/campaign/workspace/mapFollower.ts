/**
 * Keeps the marks on maps in line in the background (plan 09) and tries again
 * by itself when the line breaks: a hidden place must not stay visible until
 * someone changes something else.
 */
import { onForgetShared } from '../../../lib/api/shared';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import { reconcileMapMarks } from '../../../lib/maps/marksStore';
import { tidyDrawnMaps } from '../../../lib/maps/drawing/leftovers';
import { tellMapProblems } from './mapNotice';

/** The last one repeats */
const RETRY_AFTER_MS = [5_000, 20_000, 60_000, 300_000] as const;

/** Files that stay behind are no hurry; the work runs on every signal */
const TIDY_EVERY_MS = 600_000;

/** Waiting runs hold keys: they end when the vault is locked */
const waiting = new Set<() => void>();
onForgetShared(() => {
  for (const stop of [...waiting]) stop();
});

export interface MapFollower {
  run: (keys: CampaignKeys, identity: Identity) => Promise<void>;
  stop: () => void;
}

export function mapFollower(campaignId: string): MapFollower {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  let tidied = -Infinity;
  const stop = () => {
    clearTimeout(timer);
    waiting.delete(stop);
  };
  const run = async (keys: CampaignKeys, identity: Identity): Promise<void> => {
    stop();
    let retry: boolean;
    try {
      const problems = await reconcileMapMarks(campaignId, keys, identity);
      retry = problems.some((problem) => problem.retry);
      // A line that breaks for a moment is not worth a notice; the first retry comes within seconds
      await tellMapProblems(campaignId, tries === 0 ? problems.filter((problem) => !problem.retry) : problems, keys, identity);
    } catch (err) {
      console.error('[maps] Following the places on maps failed:', err instanceof Error ? err.name : 'unknown');
      retry = true;
    }
    if (!retry && performance.now() - tidied > TIDY_EVERY_MS) {
      tidied = performance.now();
      await tidyDrawnMaps(campaignId, keys, identity).catch((err: unknown) => console.error('[maps] Deleting replaced pictures failed:', err instanceof Error ? err.name : 'unknown'));
    }
    if (!retry) {
      tries = 0;
      return;
    }
    stop();
    timer = setTimeout(() => void run(keys, identity), RETRY_AFTER_MS[Math.min(tries, RETRY_AFTER_MS.length - 1)]);
    waiting.add(stop);
    tries += 1;
  };
  return { run, stop };
}
