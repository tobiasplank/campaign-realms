/**
 * Keeps the marks on maps in line in the background (plan 09) and tries again
 * by itself when the line breaks: a hidden place must not stay visible until
 * someone changes something else.
 */
import { reconcileMapMarks } from '../../../lib/maps/marksStore';
import { tidyDrawnMaps } from '../../../lib/maps/drawing/leftovers';
import { tellMapProblems } from './mapNotice';
import { patiently, type PatientWork } from './patiently';

/** Files that stay behind are no hurry; the work runs on every signal */
const TIDY_EVERY_MS = 600_000;

export function mapFollower(campaignId: string): PatientWork {
  let tidied = -Infinity;
  return patiently(async (keys, identity, tries) => {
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
    return retry;
  });
}
