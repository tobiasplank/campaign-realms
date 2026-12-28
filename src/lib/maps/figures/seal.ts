/**
 * Sealing boards, copies and moves (plan 20261227_plan_map_figures.md,
 * section 5). Each is bound to its place, so the server can't pass one off as
 * another: a board to its map and revision, a copy to its map or view, a move
 * to the copy and the character. The revision of a copy is counted by the
 * server, so a copy isn't bound to it, as a view isn't.
 */
import { decryptAesGcm, encryptAesGcm } from '../../crypto/aes';
import { base64ToBytes, bytesToBase64, bytesToUtf8, toBufferSource, utf8ToBytes } from '../../crypto/encoding';
import { hkdfSha256 } from '../../crypto/kdf';
import type { AesEncryptedPayload } from '../../crypto/types';
import { GCM_TAG_BYTES } from '../../crypto/padding';
import { boardJson, parseBoard } from './board';
import { copyJson, moveJson, parseCopy, parseMove, type SealedMove } from './copy';
import type { Board, Figure, SeenFigure } from './figure';
import { tagText } from './seen';

/** Sizes as in the tables campaign_map_boards, campaign_map_figures and campaign_map_moves */
export const FIGURE_SIZES = [4096, 16384, 65536] as const;
export const MOVE_SIZES = [272, 1024] as const;
const LENGTH_BYTES = 4;

const at = (...parts: string[]): Uint8Array => utf8ToBytes(['campaign-realms', ...parts].join('/').toLowerCase());
const derived = (key: string, use: string): Promise<Uint8Array> => hkdfSha256(base64ToBytes(key), new Uint8Array(), at(use, 'v1'));

async function seal(key: Uint8Array, content: unknown, sizes: readonly number[], context: Uint8Array): Promise<AesEncryptedPayload> {
  const bytes = utf8ToBytes(JSON.stringify(content));
  const size = sizes.find((one) => bytes.length <= one - GCM_TAG_BYTES - LENGTH_BYTES);
  if (size === undefined) throw new Error('figures too large');
  const padded = new Uint8Array(size - GCM_TAG_BYTES);
  new DataView(padded.buffer).setUint32(0, bytes.length);
  padded.set(bytes, LENGTH_BYTES);
  return encryptAesGcm(key, padded, context);
}

async function open(key: Uint8Array, sealed: AesEncryptedPayload, context: Uint8Array): Promise<unknown> {
  try {
    const padded = await decryptAesGcm(key, sealed, context);
    const length = new DataView(padded.buffer, padded.byteOffset, padded.byteLength).getUint32(0);
    if (length > padded.length - LENGTH_BYTES || padded.subarray(LENGTH_BYTES + length).some((byte) => byte !== 0)) return null;
    return JSON.parse(bytesToUtf8(padded.subarray(LENGTH_BYTES, LENGTH_BYTES + length)));
  } catch {
    return null;
  }
}

interface BoardAt {
  campaignId: string;
  mapId: string;
  revision: number;
}
const boardAt = ({ campaignId, mapId, revision }: BoardAt) => at('map-board', 'v1', campaignId, mapId, String(revision));
/** `key` of the head; `sheets` of the map in force (`boardJson`) */
export const sealBoard = async (key: string, place: BoardAt, board: Board, sheets: readonly string[]) => seal(await derived(key, 'map-board'), boardJson(board, sheets), FIGURE_SIZES, boardAt(place));
export const openBoard = async (key: string, place: BoardAt, sealed: AesEncryptedPayload): Promise<Board | null> => parseBoard(await open(await derived(key, 'map-board'), sealed, boardAt(place)));

/** `key` of the map's picture without fog, otherwise the one of the view with the number beside the copy; `sheet` the map or the view */
const copyAt = (campaignId: string, sheet: string) => at('map-figures', 'v1', campaignId, sheet);
export const sealCopy = async (key: string, campaignId: string, sheet: string, figures: readonly SeenFigure[]) => seal(await derived(key, 'map-figures'), copyJson(figures), FIGURE_SIZES, copyAt(campaignId, sheet));
export const openCopy = async (key: string, campaignId: string, sheet: string, sealed: AesEncryptedPayload): Promise<SeenFigure[] | null> => parseCopy(await open(await derived(key, 'map-figures'), sealed, copyAt(campaignId, sheet)));

const moveAt = (campaignId: string, sheet: string, character: string) => at('map-move', 'v1', campaignId, sheet, character);
/** With the key of the copy it is made on */
export const sealMove = async (key: string, campaignId: string, sheet: string, character: string, move: SealedMove) => seal(await derived(key, 'map-move'), moveJson(move), MOVE_SIZES, moveAt(campaignId, sheet, character));
export const openMove = async (key: string, campaignId: string, sheet: string, character: string, sealed: AesEncryptedPayload): Promise<SealedMove | null> => parseMove(await open(await derived(key, 'map-move'), sealed, moveAt(campaignId, sheet, character)));

/** 12 bytes in 16 characters that need no escaping */
const mark = (bytes: Uint8Array): string => bytesToBase64(bytes).replaceAll('+', '-').replaceAll('/', '_');
/** Ids of figures and spots */
export const newMark = (random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): string => mark(random(new Uint8Array(12)));

/** The tags of these figures in one copy; `key` of the head, which players never have */
export async function tagsOf(key: string, figures: readonly Figure[], sheet: string, begun: Board['begun']): Promise<(figure: Figure) => string> {
  if (figures.length === 0) return () => '';
  const hmac = await crypto.subtle.importKey('raw', toBufferSource(await derived(key, 'map-figure-tags')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const tags = new Map(await Promise.all(figures.map(async (figure) => [figure.id, mark(new Uint8Array(await crypto.subtle.sign('HMAC', hmac, toBufferSource(utf8ToBytes(tagText(figure, sheet, begun))))).subarray(0, 12))] as const)));
  return ({ id }) => tags.get(id) ?? '';
}
