/**
 * Pictures of SRD entries in packs (plan
 * 20261221_plan_next_stage/06_text_items.md): asking for one picture would
 * tell the server what a member owns, prepares or fights ([SEC-1]). Pages ask
 * for every pack of a kind instead, whatever they show. A kind has a fixed
 * number of packs, so a changed picture renews one of them; the address
 * carries the version, so browsers keep a pack for good. Lists take small
 * pictures; the larger ones (`largeOf`) and those of the cards of fights (`wide`)
 * are packs of their own, which only pages with such views ask for. Server side:
 * picturePacksServer.ts; views: useSrdPicture.ts.
 */
import { apiFetch } from '../api/request';
import { fetchWire } from '../api/client';
import { arr, looseObject, narrowed } from '../api/wire';
import { objectWith } from '../validate';
import { isSrdImagePath } from './overrides';
import type { PackKind } from './pictureKinds';

/** Packs of each kind */
export const PACK_COUNT = 8;
/** Bytes that hold the length of the list at the start of a pack */
const HEAD_BYTES = 4;

export interface PackedPicture {
  /** Path of the original in the bucket `srd-images`, as entries and stored fights name it */
  path: string;
  /** WebP, or AVIF for default pictures */
  bytes: Uint8Array<ArrayBuffer>;
}

/** A pack: length of the list, the list `[{ path, size }]` as JSON, then the pictures one after another */
export function writePack(pictures: readonly PackedPicture[]): Uint8Array<ArrayBuffer> {
  const list = new TextEncoder().encode(JSON.stringify(pictures.map(({ path, bytes }) => ({ path, size: bytes.length }))));
  const pack = new Uint8Array(HEAD_BYTES + list.length + pictures.reduce((sum, { bytes }) => sum + bytes.length, 0));
  new DataView(pack.buffer).setUint32(0, list.length);
  pack.set(list, HEAD_BYTES);
  let at = HEAD_BYTES + list.length;
  for (const { bytes } of pictures) {
    pack.set(bytes, at);
    at += bytes.length;
  }
  return pack;
}

/** The pictures of a pack; null for anything `writePack` does not write */
export function parsePack(pack: Uint8Array<ArrayBuffer>): PackedPicture[] | null {
  if (pack.length < HEAD_BYTES) return null;
  const start = HEAD_BYTES + new DataView(pack.buffer, pack.byteOffset, pack.byteLength).getUint32(0);
  if (start > pack.length) return null;
  let list: unknown;
  try {
    list = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(pack.subarray(HEAD_BYTES, start)));
  } catch {
    return null;
  }
  if (!Array.isArray(list)) return null;
  const pictures: PackedPicture[] = [];
  let at = start;
  for (const entry of list as unknown[]) {
    const row = objectWith(entry, ['path', 'size']);
    if (!row || !isSrdImagePath(row.path) || typeof row.size !== 'number' || !Number.isInteger(row.size) || row.size < 1 || at + row.size > pack.length) return null;
    pictures.push({ path: row.path, bytes: pack.subarray(at, at + row.size) });
    at += row.size;
  }
  return at === pack.length ? pictures : null;
}

const ADDRESS = /^\/api\/srd\/pictures\/([a-z-]+)\/[0-7]\?v=[\w-]{16}$/;
export const packAddress = (kind: PackKind, pack: number, version: string) => `/api/srd/pictures/${kind}/${pack}?v=${version}`;
const addressWire = narrowed((value) => (typeof value === 'string' && ADDRESS.test(value) ? value : null));
const listWire = looseObject({ packs: arr(addressWire) });

/** Addresses of every kind's packs, asked once per page; the question names no kind */
let addresses: Promise<string[]> | null = null;
function packAddresses(): Promise<string[]> {
  if (!addresses) {
    const request = fetchWire('/api/srd/pictures', { priority: 'low' }, listWire, (status) => new Error(`HTTP ${status}`)).then(({ packs }) => packs);
    request.catch(() => (addresses = null));
    addresses = request;
  }
  return addresses;
}

/** Packs under way at once: the first pictures show early, and the page's own requests keep free connections */
const LOADS = 2;

/** Loads all packs of a kind, always in the same order, and hands over each as it arrives; rejects when one failed, after the others arrived */
export async function loadPacks(kind: PackKind, onPack: (pictures: readonly PackedPicture[]) => void): Promise<void> {
  const waiting = (await packAddresses()).filter((address) => ADDRESS.exec(address)?.[1] === kind);
  const failures: unknown[] = [];
  const next = async (): Promise<void> => {
    for (let address = waiting.shift(); address; address = waiting.shift()) {
      try {
        const response = await apiFetch(address, { priority: 'low' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const pictures = parsePack(new Uint8Array(await response.arrayBuffer()));
        if (!pictures) throw new Error('unknown pack format');
        onPack(pictures);
      } catch (err) {
        failures.push(err);
      }
    }
  };
  await Promise.all(Array.from({ length: LOADS }, next));
  if (failures.length > 0) throw failures[0];
}
