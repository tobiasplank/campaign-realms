/**
 * Pictures of a scene and what lies on the table (plan
 * 20261221_plan_next_stage/07b, step 1). A picture is a content row only DM
 * roles read: the encrypted file with its key, the line players see below it
 * and a note they never see. Showing it copies file and line, never the note,
 * into the state of the table (stage.ts).
 */
import { hasOnly, isObject, isText, isUuid } from '../validate';
import { parseWikiImage, type WikiImage } from '../wiki/imagePayload';
import { parseMapPiece, type MapPiece } from './mapPiece';
import { isMoment } from './moment';
import { parsePaperPiece, type PaperPiece } from './paper';

export const PICTURE_LIMITS = {
  /** What DM roles call the picture */
  name: 80,
  line: 200,
  note: 2000,
  /** Long side of the picture and of its preview, in pixels */
  edge: 2048,
  previewEdge: 480,
  /** What the browser aims for: pictures share the campaign's room with everything else */
  goodBytes: 600 * 1024,
} as const;

/** A file of a picture; its words stand in the line, so it carries no text of its own */
export type SceneImage = Omit<WikiImage, 'alt'>;

/** What everyone may see of a picture that is shown */
export interface SceneSight {
  image: SceneImage;
  /** Small file for lists, so they never load the large one */
  preview: SceneImage;
  line?: string;
}

/** Content kind `scene_picture`, visibility `gm` */
export interface ScenePicturePayload extends SceneSight {
  v: 1;
  /** Only DM roles read name and note (plan 20261229_plan_picture_albums.md) */
  name?: string;
  note?: string;
  /** It never stands in "Shown today": once it leaves the table, nobody but DM roles can open it again */
  once?: true;
}

/** A picture on the table; `id` is the row it was shown from */
export interface StagePiece extends SceneSight {
  type: 'picture';
  id: string;
  /** When it was shown last */
  at: string;
}

/** What can lie on the table: a picture, a view of a quest or document (paper.ts) or of a map (mapPiece.ts) */
export type Shown = StagePiece | PaperPiece | MapPiece;

function parseSight(value: Record<string, unknown>): SceneSight | null {
  const image = parseWikiImage(value.image);
  const preview = parseWikiImage(value.preview);
  if (!image || !preview || 'alt' in image || 'alt' in preview) return null;
  if (value.line !== undefined && !isText(value.line, PICTURE_LIMITS.line)) return null;
  return { image, preview, ...(value.line === undefined ? {} : { line: value.line }) };
}

export function parseScenePicture(value: Record<string, unknown>): ScenePicturePayload | null {
  if (!hasOnly(value, ['v', 'image', 'preview', 'name', 'line', 'note', 'once'])) return null;
  const { name, note, once } = value;
  const sight = parseSight(value);
  if (!sight || (name !== undefined && !isText(name, PICTURE_LIMITS.name)) || (note !== undefined && !isText(note, PICTURE_LIMITS.note)) || (once !== undefined && once !== true)) return null;
  return { v: 1, ...sight, ...(name === undefined ? {} : { name }), ...(note === undefined ? {} : { note }), ...(once ? { once } : {}) };
}

export function parseStagePiece(value: unknown): StagePiece | null {
  if (!isObject(value) || !hasOnly(value, ['type', 'id', 'at', 'image', 'preview', 'line'])) return null;
  const sight = parseSight(value);
  if (!sight || value.type !== 'picture' || !isUuid(value.id) || !isMoment(value.at)) return null;
  return { type: 'picture', id: value.id, at: value.at, ...sight };
}

export const parseShown = (value: unknown): Shown | null => parseStagePiece(value) ?? parsePaperPiece(value) ?? parseMapPiece(value);

/** The picture as it lies on the table: without what only DM roles read */
export const pieceOf = (id: string, { image, preview, line }: ScenePicturePayload, now: Date): StagePiece => ({
  type: 'picture',
  id,
  at: now.toISOString(),
  image,
  preview,
  ...(line === undefined ? {} : { line }),
});
