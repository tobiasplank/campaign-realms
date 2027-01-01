/**
 * Keeps the whereabouts where their readers allow (hiddenWhereabouts.ts):
 * when a place becomes hidden, the row every member reads stops naming it;
 * when it is opened up, it is named again. Also brings a row in line that was
 * stored before hidden places existed.
 *
 * Runs in the browser of DM roles (`AudienceAutomat`), writes only when
 * something stands in the wrong place, and a second run finds nothing to do.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { ownWritesDone } from './ownWrites';
import { ContentRequestError, deleteCampaignContent, fetchContentOutline } from '../campaignContent/client';
import { isDue, leavesAlone } from '../campaignContent/runs';
import { contentVisibility, loadWhereabouts, whereaboutsRows, type OpenWhereabouts } from './index';
import { stillPlaced, storeWhereabouts, whereaboutsInPlace } from './saving';
import { NO_PLACES, samePlaces, splitWhereabouts } from './hiddenWhereabouts';
import type { VisibilityOf } from './links';

/** Another DM may have moved somebody meanwhile; the next try reads anew */
const TRIES = 3;

/** An older row counts for nothing, so it is removed as soon as it names something hidden */
const exposing = (current: OpenWhereabouts, visibilityOf: VisibilityOf) =>
  current.superseded.filter(({ payload }) => !samePlaces(splitWhereabouts(payload, payload, visibilityOf).hidden, NO_PLACES));

export interface WhereaboutsRun {
  stored: boolean;
  /** Players can still read something hidden, or don't see it again, because storing failed */
  failed: boolean;
}

export async function reconcileWhereabouts(campaignId: string, keys: CampaignKeys, identity: Identity, onHiding?: () => void): Promise<WhereaboutsRun> {
  await ownWritesDone();
  const outline = await fetchContentOutline(campaignId);
  const hides = outline.some((row) => (row.kind === 'whereabouts' && row.withheld) || row.kind === 'world_secret' || (row.kind === 'world' && row.visibility === 'gm'));
  if (!hides || !outline.some((row) => row.kind === 'whereabouts')) return { stored: false, failed: false };
  const known = new Map(outline.map((row) => [row.id, row.visibility]));
  for (let left = TRIES; left > 0; left--) {
    const current = await loadWhereabouts(campaignId, keys, identity);
    // A row that did not open says nothing about what it names
    if (!current.stored) return { stored: false, failed: false };
    const wanted = (visibilityOf: VisibilityOf) => splitWhereabouts(current.whereabouts, current.stored, visibilityOf);
    const rows = whereaboutsRows(current);
    const due = (visibilityOf: VisibilityOf) => {
      const split = wanted(visibilityOf);
      return (current.handle?.withheld || !whereaboutsInPlace(current, split)) && isDue(rows, current.handle, stillPlaced(current.stored, split.hidden));
    };
    const settled = (visibilityOf: VisibilityOf) => !due(visibilityOf) && exposing(current, visibilityOf).length === 0;
    if (left === TRIES && settled((id) => known.get(id))) return { stored: false, failed: false };
    // The shared outline may be a minute old; before anything is written, ask again
    const fresh = await contentVisibility(campaignId);
    const visibilityOf: VisibilityOf = (id) => fresh.get(id);
    if (settled(visibilityOf)) return { stored: false, failed: false };
    try {
      const split = wanted(visibilityOf);
      // Characters marked as apart whose place may stand in a row these keys don't open keep their mark
      if (stillPlaced(current.stored, split.hidden)) onHiding?.();
      const waits = current.closed && !current.hidden && samePlaces(split.hidden, NO_PLACES);
      if (!waits && due(visibilityOf) && !(await leavesAlone(rows, current.handle, 'hide'))) await storeWhereabouts(campaignId, split, current, keys, identity);
      for (const row of exposing(current, visibilityOf)) await deleteCampaignContent(campaignId, row.id);
      return { stored: true, failed: false };
    } catch (err) {
      console.error('[world] Bringing the whereabouts in line failed:', err instanceof ContentRequestError ? err.status : 'unknown');
    }
  }
  return { stored: false, failed: true };
}
