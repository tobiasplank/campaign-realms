/**
 * Ids of rows only DM roles read, when a thing has at most one of them (plan
 * 09; hidden links of the world register make theirs in the same way).
 *
 * The id is the same for every DM role with this DM key, so of two who create
 * the row at once one is refused. Players can't compute it: with an id they
 * know they could take it for a row of their own, which keeps the thing from
 * being hidden, or ask the server whether it exists. After a change of the DM
 * key new rows get other ids; stored rows are found by what they name inside,
 * never by their id.
 */
import { bytesToHex, utf8ToBytes } from './encoding';
import { hkdfSha256 } from './kdf';

/** `use` names the kind of row, so two kinds about one thing get different ids */
export async function keyedRowId(use: string, campaignId: string, subjectId: string, dmKey: Uint8Array): Promise<string> {
  const bytes = await hkdfSha256(dmKey, utf8ToBytes(campaignId.toLowerCase()), utf8ToBytes(`campaign-realms/${use}/v1:${subjectId.toLowerCase()}`), 16);
  // UUID version 8: bits of our own
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytesToHex(bytes);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

/** Whether an id was worked out by `keyedRowId`, with any version of the DM key: all other rows get ids of version 7 */
export const isKeyedRowId = (id: string): boolean => id[14] === '8';
