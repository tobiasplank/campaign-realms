/**
 * What browser and server send each other about fog on maps (plan
 * 20261225_plan_map_fog.md, section 3). The server sees which group a view
 * belongs to, numbers, sizes and ciphertext, never what is uncovered.
 */
import { base64ByteLength } from '../../characters/wire';
import { parseSaveContentBody, type SaveContentBody } from '../../campaignContent/wire';
import { isInt, isUuid, objectWith } from '../../validate';
import { isMapPath } from '../map';
import { VIEW_FILES_MAX } from './view';

/** Groups with a view of one map, and at most as many in one save */
export const FOG_GROUPS_MAX = 12;
/** Fog and view of every group at their largest in Base64 (2.1 MB), and the names of their files */
export const FOG_BODY_BYTES = 3 * 1024 * 1024;
/** Sizes as in the tables campaign_map_fogs and campaign_map_views */
const SIZES = [1024, 4096, 16384, 65536];
const REVISION_MAX = 999_999_999;
const GROUP = /^[pc]:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export interface Sealed {
  /** Base64 */
  iv: string;
  ciphertext: string;
}

export interface SealedFog extends Sealed {
  /** Id of the head */
  view: string;
  /** `p:<party>` or `c:<character>` with the first version, null afterwards: a view never changes its group */
  group: string | null;
  /** One above the version it was made from */
  revision: number;
  /** What players get now: null as before, no files nothing any more, otherwise a new view and all its pictures */
  seen: null | { files: [] } | (Sealed & { files: string[] });
}

export function parseSealed(iv: unknown, ciphertext: unknown, sizes: readonly number[] = SIZES): Sealed | null {
  if (typeof iv !== 'string' || base64ByteLength(iv, 12) !== 12) return null;
  return typeof ciphertext === 'string' && sizes.includes(base64ByteLength(ciphertext, 65536) ?? 0) ? { iv, ciphertext } : null;
}

function parseSeen(value: unknown): SealedFog['seen'] | undefined {
  if (value === null) return null;
  const raw = objectWith(value, ['iv', 'ciphertext', 'files']);
  if (!raw || !Array.isArray(raw.files) || raw.files.length > VIEW_FILES_MAX || !raw.files.every(isMapPath) || new Set(raw.files).size !== raw.files.length) return undefined;
  if (raw.files.length === 0) return raw.iv === undefined && raw.ciphertext === undefined ? { files: [] } : undefined;
  const sealed = parseSealed(raw.iv, raw.ciphertext);
  return sealed ? { ...sealed, files: raw.files } : undefined;
}

function parseSealedFog(value: unknown): SealedFog | null {
  const raw = objectWith(value, ['view', 'group', 'revision', 'iv', 'ciphertext', 'seen']);
  if (!raw || !isUuid(raw.view) || !isInt(raw.revision, 1, REVISION_MAX)) return null;
  const group = raw.revision > 1 && raw.group === null ? null : raw.revision === 1 && typeof raw.group === 'string' && GROUP.test(raw.group) ? raw.group : undefined;
  const [sealed, seen] = [parseSealed(raw.iv, raw.ciphertext), parseSeen(raw.seen)];
  return group === undefined || !sealed || seen === undefined ? null : { view: raw.view, group, revision: raw.revision, ...sealed, seen };
}

/** One to twelve groups, each view once */
export function parseSealedFogs(value: unknown): SealedFog[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > FOG_GROUPS_MAX) return null;
  const fogs = value.flatMap((one) => parseSealedFog(one) ?? []);
  return fogs.length === value.length && new Set(fogs.map(({ view }) => view)).size === fogs.length ? fogs : null;
}

/** Ends the fog of a map and stores it as its players see it from now on */
export interface LiftFog {
  mapId: string;
  content: SaveContentBody;
  /** Moves of players nobody took over go with the views; false: 409 while there are any. Pages before the figures don't send it. */
  dropMoves?: boolean;
}

export function parseLiftFog(value: unknown): LiftFog | null {
  const raw = objectWith(value, ['action', 'mapId', 'content', 'dropMoves']);
  if (!raw || raw.action !== 'lift' || !isUuid(raw.mapId) || !(raw.dropMoves === undefined || typeof raw.dropMoves === 'boolean')) return null;
  const content = parseSaveContentBody(raw.content);
  return content?.kind === 'map' && content.envelope.revision > 1 ? { mapId: raw.mapId, content, ...(raw.dropMoves === undefined ? {} : { dropMoves: raw.dropMoves }) } : null;
}

/** Views in one answer: together 4 MB at their largest, most are far smaller */
export const VIEWS_AT_ONCE = 48;
/** Maps whose fogs come in one answer, every one with up to twelve groups */
export const MAPS_AT_ONCE = 8;

const idsOf = (max: number) => (value: string): string[] | null => {
  if (value.length > 37 * max) return null;
  const ids = value.split(',');
  return ids.length <= max && ids.every(isUuid) ? ids : null;
};
/** Views to load, from the address */
export const parseViewIds = idsOf(VIEWS_AT_ONCE);
/** Maps whose fogs to load, from the address */
export const parseMapIds = idsOf(MAPS_AT_ONCE);
