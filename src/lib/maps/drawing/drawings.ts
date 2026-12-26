/**
 * The drawings of a campaign (plan 20261224_plan_map_drawing.md, sections 3
 * and 5): the list DM roles see, a new one and deleting one. A drawing
 * without a finished map is a draft; so is one whose map was deleted.
 */
import type { CampaignKeys } from '../../campaign/keys';
import { deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent } from '../../campaignContent/client';
import { uuidV7 } from '../../crypto/campaignContent';
import type { Identity } from '../../crypto/identity';
import { DRAWING_CONTENT } from '../kinds';
import { fetchDrawings, fetchDrawingSettings, pieceStore } from './client';
import { newDrawingHead } from './head';
import { newWriter } from './merge';
import { packChanges, NO_PIECES } from './pieces';
import { setSettings, type DrawingSettings } from './settings';

/** A drawing and what opens its pieces */
export interface OpenableDrawing {
  id: string;
  /** From its head */
  key: string;
  /** The finished map it made */
  mapId: string | null;
}

export interface DraftDrawing extends OpenableDrawing {
  /** Null when it can't be read */
  title: string | null;
}

const nameOf = (err: unknown) => (err instanceof Error ? err.name : 'unknown');

/** Every drawing whose head can be opened; one that can't never keeps the others from being read */
export async function loadDrawings(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenableDrawing[]> {
  const [records, rows] = await Promise.all([fetchCampaignContent(campaignId, ['map_drawing']), fetchDrawings(campaignId)]);
  const mapOf = new Map(rows.map((row) => [row.id, row.mapId]));
  const opened = await Promise.all(
    records.map(async (record): Promise<OpenableDrawing | null> => {
      const result = await openCampaignContent(DRAWING_CONTENT, record, keys, identity).catch((err: unknown) => {
        console.error('[maps] Opening a drawing failed:', nameOf(err));
        return null;
      });
      return result?.ok ? { id: record.id, key: result.value.payload.key, mapId: mapOf.get(record.id) ?? null } : null;
    }),
  );
  return opened.filter((drawing) => drawing !== null);
}

/** The drawings without a finished map, with their titles */
export const loadDrafts = (campaignId: string, drawings: readonly OpenableDrawing[]): Promise<DraftDrawing[]> =>
  Promise.all(
    drawings
      .filter(({ mapId }) => mapId === null)
      .map(async (drawing) => {
        const settings = await fetchDrawingSettings(campaignId, drawing.id, drawing.key).catch((err: unknown) => {
          console.error('[maps] Reading the title of a drawing failed:', nameOf(err));
          return null;
        });
        return { ...drawing, title: settings?.title ?? null };
      }),
  );

export const deleteDrawing = deleteCampaignContent;

/** Stores the head and what belongs to the whole drawing. When the second fails, the first is taken back. */
export async function createDrawing(campaignId: string, settings: DrawingSettings, keys: CampaignKeys, identity: Identity): Promise<OpenableDrawing> {
  const payload = newDrawingHead();
  const id = uuidV7();
  const { contents } = await packChanges(new Map(), NO_PIECES, [null], setSettings(null, settings, newWriter()));
  await saveCampaignContent(DRAWING_CONTENT, { campaignId, kind: 'map_drawing', visibility: 'gm', payload, id }, keys, identity);
  try {
    await pieceStore(campaignId, id, payload.key).save([...contents].map(([slot, content]) => ({ slot, revision: 1, content })));
  } catch (err) {
    await deleteDrawing(campaignId, id).catch(() => undefined);
    throw err;
  }
  return { id, key: payload.key, mapId: null };
}
