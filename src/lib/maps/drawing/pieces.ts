/**
 * A drawing as the pieces the server stores (plan
 * 20261224_plan_map_drawing.md, section 3): at most 64 of them, each at most
 * 64 KiB when it is sealed. JSON packed with deflate, because positions
 * repeat a lot and a dense map would not fit otherwise.
 *
 * A part stays in its piece, so a change stores one piece anew and not the
 * whole drawing. Only a piece that grows too large gives parts away; all
 * pieces of a save are stored in one step, so none can get lost on the way.
 * A part that stands in two pieces all the same is merged like any other
 * change (`mergeEntries`).
 *
 * Whether everything fits is known here, before anything is sent:
 * `roomLeft` for a hint in time, `DrawingFullError` when it is too late.
 */
import { packText, unpackText } from '../../crypto/packing';
import { GCM_TAG_BYTES } from '../../crypto/padding';
import { objectWith } from '../../validate';
import { parseEntries, type Drawing, type DrawingEntry } from './merge';
import { parseStamps, stampsById, writtenStamps, type FieldStamps, type WrittenStamps } from './pending';
import { parseSettings, type StampedSettings } from './settings';

/** As in the table campaign_map_pieces */
export const PIECES_MAX = 64;
/** Largest ciphertext of a piece without its tag and the length in the padding */
export const PIECE_BYTES_MAX = 64 * 1024 - GCM_TAG_BYTES - 4;
/** New parts go to a new piece from here on (unpacked), so that saving a change stays small as long as there are free pieces */
const PIECE_BYTES_GOOD = 40 * 1024;
/** Unpacked content no honest piece reaches */
const UNPACKED_MAX = 4 * 1024 * 1024;

/** Which part stands in which piece, and how large the pieces are (packed) */
export interface Pieces {
  slotOf: ReadonlyMap<string, number>;
  sizes: ReadonlyMap<number, number>;
}

/** The piece that holds what belongs to the whole drawing */
export const SETTINGS_SLOT = 0;

export const NO_PIECES: Pieces = { slotOf: new Map(), sizes: new Map() };

/** The drawing is larger than its pieces hold; nothing was sent */
export class DrawingFullError extends Error {
  constructor() {
    super('drawing full');
    this.name = 'DrawingFullError';
  }
}

const packed = (texts: readonly string[], stamps: readonly string[], settings: string): Promise<Uint8Array> =>
  packText(`{"v":1,${settings && `"settings":${settings},`}"entries":[${texts.join(',')}]${stamps.length > 0 ? `,"stamps":[${stamps.join(',')}]` : ''}}`);

/** What stands in a piece once it is opened and unpacked */
export interface PiecePayload {
  v: 1;
  /** Only in piece 0 */
  settings?: StampedSettings;
  entries: DrawingEntry[];
  /** When fields of the parts were changed (pending.ts); not for parts that are as they were made */
  stamps?: WrittenStamps[];
}

/** The same, read */
export interface ReadPiece {
  settings: StampedSettings | null;
  entries: DrawingEntry[];
  stamps: ReadonlyMap<string, FieldStamps>;
}

export function parsePiece(value: unknown): PiecePayload | null {
  const raw = objectWith(value, ['v', 'settings', 'entries', 'stamps']);
  const entries = raw?.v === 1 ? parseEntries(raw.entries) : null;
  if (!raw || !entries) return null;
  const [settings, stamps] = [raw.settings === undefined ? undefined : parseSettings(raw.settings), raw.stamps === undefined ? undefined : parseStamps(raw.stamps, entries)];
  return settings === null || stamps === null ? null : { v: 1, ...(settings && { settings }), entries, ...(stamps && { stamps }) };
}

/** What a piece holds, or null when it isn't one */
export async function unpackPiece(content: Uint8Array): Promise<ReadPiece | null> {
  if (content.length > PIECE_BYTES_MAX) return null;
  try {
    const text = await unpackText(content, UNPACKED_MAX);
    const piece = text === null ? null : parsePiece(JSON.parse(text));
    return piece && { settings: piece.settings ?? null, entries: piece.entries, stamps: stampsById(piece.stamps) };
  } catch {
    // Broken JSON
    return null;
  }
}

/**
 * The pieces to store after these parts changed. `pieces` is the state once
 * they are stored; a save that fails keeps the old one. `settings` always go
 * along with piece 0; `changed` names them by `null`. `stampsOf`: when the
 * fields of a part were changed, stored beside it.
 */
export async function packChanges(drawing: Drawing, before: Pieces, changed: Iterable<string | null>, settings: StampedSettings | null = null, stampsOf?: (entry: DrawingEntry) => FieldStamps): Promise<{ pieces: Pieces; contents: Map<number, Uint8Array> }> {
  const slotOf = new Map(before.slotOf);
  const sizes = new Map(before.sizes);
  const texts = new Map([...drawing].map(([id, entry]) => [id, JSON.stringify(entry)]));
  const stamps = new Map(
    [...drawing].flatMap(([id, entry]) => {
      const written = stampsOf && writtenStamps(entry, stampsOf(entry));
      return written ? [[id, JSON.stringify(written)] as const] : [];
    }),
  );
  const lengthOf = (id: string) => (texts.get(id)?.length ?? 0) + (stamps.get(id)?.length ?? 0);
  const filled = new Array<number>(PIECES_MAX).fill(0);
  const used = new Set(slotOf.values());
  for (const [id, slot] of slotOf) filled[slot] += lengthOf(id);
  const settingsText = settings ? JSON.stringify(settings) : '';
  filled[SETTINGS_SLOT] += settingsText.length;

  /** The first piece with room, then a new one, then the emptiest */
  const slotFor = (length: number, not?: number): number => {
    const slots = filled.map((_, slot) => slot).filter((slot) => slot !== not);
    const slot = slots.find((one) => used.has(one) && filled[one] + length <= PIECE_BYTES_GOOD) ?? slots.find((one) => !used.has(one)) ?? slots.reduce((least, one) => (filled[one] < filled[least] ? one : least));
    used.add(slot);
    return slot;
  };
  const put = (id: string, slot: number) => {
    const old = slotOf.get(id);
    if (old !== undefined) filled[old] -= lengthOf(id);
    filled[slot] += lengthOf(id);
    slotOf.set(id, slot);
  };

  const waiting = new Set<number>();
  for (const id of changed) {
    if (id === null) {
      used.add(SETTINGS_SLOT);
      waiting.add(SETTINGS_SLOT);
      continue;
    }
    if (!drawing.has(id)) continue;
    if (!slotOf.has(id)) put(id, slotFor(lengthOf(id)));
    waiting.add(slotOf.get(id) ?? 0);
  }
  const contents = new Map<number, Uint8Array>();
  // Every piece may give parts away a few times; a drawing that needs more doesn't fit
  let tries = 4 * PIECES_MAX;
  for (const slot of waiting) {
    waiting.delete(slot);
    const ids = [...slotOf].flatMap(([id, one]) => (one === slot && drawing.has(id) ? [id] : []));
    const content = await packed(ids.map((id) => texts.get(id) ?? ''), ids.flatMap((id) => stamps.get(id) ?? []), slot === SETTINGS_SLOT ? settingsText : '');
    if (content.length <= PIECE_BYTES_MAX) {
      contents.set(slot, content);
      sizes.set(slot, content.length);
      continue;
    }
    tries -= 1;
    if (tries === 0 || ids.length < 2) throw new DrawingFullError();
    // The later half goes, so what was there first stays
    const goal = filled[slot] / 2;
    for (const id of ids.reverse()) {
      if (filled[slot] <= goal) break;
      const other = slotFor(lengthOf(id), slot);
      put(id, other);
      waiting.add(other);
    }
    waiting.add(slot);
  }
  return { pieces: { slotOf, sizes }, contents };
}

/** `tight`: the editor says it in time. `full`: it takes no new parts, but changes and deletes still have room to be stored. */
export type RoomLeft = 'room' | 'tight' | 'full';

/** Share of the room the drawing takes, from 0 to 1 */
export const fullness = ({ sizes }: Pieces): number => [...sizes.values()].reduce((sum, size) => sum + size, 0) / (PIECES_MAX * PIECE_BYTES_MAX);

export function roomLeft(pieces: Pieces): RoomLeft {
  const share = fullness(pieces);
  return share >= 0.9 ? 'full' : share >= 0.75 ? 'tight' : 'room';
}
