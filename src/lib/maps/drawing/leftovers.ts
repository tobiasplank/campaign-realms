/**
 * Files of pictures a drawn map no longer shows (plan
 * 20261224_plan_map_drawing.md, section 4, point 4). "Done" deletes them
 * itself; when that fails, or a browser is closed on the way, any browser of
 * a DM role does it later. The database lets go only what is older than a
 * day: a younger file may belong to an upload that still runs. In a campaign
 * that may not draw (any more) or is archived, the files go with their map.
 */
import { fetchContentOutline } from '../../campaignContent/client';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { loadMaps } from '../marksStore';
import { DrawingRequestError, fetchDrawnFiles, sendDrawingAction } from './client';

/** Maps looked after in one run, below the limit of the database */
const MAPS_MAX = 10;

export async function tidyDrawnMaps(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<void> {
  if (!(await fetchContentOutline(campaignId)).some((row) => row.kind === 'map_drawing')) return;
  try {
    const drawn = (await fetchDrawnFiles(campaignId)).filter(({ old }) => old > 0);
    if (drawn.length === 0) return;
    const { maps } = await loadMaps(campaignId, keys, identity);
    let tidied = 0;
    for (const { id, mapId, files } of drawn) {
      const open = maps.find((map) => map.id === mapId);
      // A map that can't be opened doesn't say which files it needs
      if (!open || files <= open.map.payload.picture.files.length || tidied >= MAPS_MAX) continue;
      tidied += 1;
      await sendDrawingAction(campaignId, { action: 'tidy', drawingId: id, mapId: open.id, revision: open.map.handle.revision, keep: open.map.payload.picture.files.map(({ path }) => path), replaced: [] });
    }
  } catch (err) {
    // Refused for good or changed just now: the next run looks again
    if (!(err instanceof DrawingRequestError && (err.status === 403 || err.status === 409))) throw err;
  }
}
