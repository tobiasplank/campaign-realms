/**
 * Sealing fogs and views (plan 20261225_plan_map_fog.md, section 3): JSON,
 * packed, padded to one of the sizes the tables take. A fog is bound to its
 * revision; the version of a view is counted by the server, so a view is
 * bound to its head only.
 */
import { decryptAesGcm, encryptAesGcm } from '../../crypto/aes';
import { base64ToBytes, utf8ToBytes } from '../../crypto/encoding';
import { packText, unpackText } from '../../crypto/packing';
import { GCM_TAG_BYTES, padPlaintext, unpadPlaintext } from '../../crypto/padding';
import type { AesEncryptedPayload } from '../../crypto/types';
import { fogJson, parseFog, type FogPayload } from './state';
import { parseMapView, viewJson, type MapViewPayload } from './view';

/** Largest packed content: 64 KiB sealed, without tag and the length in the padding */
const BYTES_MAX = 64 * 1024 - GCM_TAG_BYTES - 4;
/** Two masks of the largest map and all file names, with room */
const UNPACKED_MAX = 2 * 1024 * 1024;

/** The edges of what is uncovered are too many to be stored; nothing was sent */
export class FogFullError extends Error {
  constructor() {
    super('fog full');
    this.name = 'FogFullError';
  }
}

const fogContext = (campaignId: string, view: string, revision: number) => utf8ToBytes(`campaign-realms/map-fog/v1/${campaignId.toLowerCase()}/${view.toLowerCase()}/${revision}`);
const viewContext = (campaignId: string, view: string) => utf8ToBytes(`campaign-realms/map-view/v1/${campaignId.toLowerCase()}/${view.toLowerCase()}`);

async function seal(key: string, content: unknown, context: Uint8Array): Promise<AesEncryptedPayload> {
  const bytes = await packText(JSON.stringify(content));
  if (bytes.length > BYTES_MAX) throw new FogFullError();
  return encryptAesGcm(base64ToBytes(key), padPlaintext(bytes), context);
}

async function open(key: string, sealed: AesEncryptedPayload, context: Uint8Array): Promise<unknown> {
  try {
    const bytes = unpadPlaintext(await decryptAesGcm(base64ToBytes(key), sealed, context));
    const text = await unpackText(bytes, UNPACKED_MAX);
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

/** `key` of the fogs from the map, Base64 */
export const sealFog = (key: string, campaignId: string, view: string, revision: number, fog: FogPayload) => seal(key, fogJson(fog), fogContext(campaignId, view, revision));
/** Null when key, place or content don't belong together */
export const openFog = async (key: string, campaignId: string, view: string, revision: number, sealed: AesEncryptedPayload): Promise<FogPayload | null> => parseFog(await open(key, sealed, fogContext(campaignId, view, revision)));

/** `keys` of the head; the last one seals */
export const sealView = (keys: readonly string[], campaignId: string, view: string, payload: MapViewPayload) => seal(keys[keys.length - 1], viewJson(payload), viewContext(campaignId, view));
/** The head may have got a new key since the state was saved, so the older ones are tried too */
export async function openView(keys: readonly string[], campaignId: string, view: string, sealed: AesEncryptedPayload): Promise<MapViewPayload | null> {
  for (const key of [...keys].reverse()) {
    const payload = parseMapView(await open(key, sealed, viewContext(campaignId, view)));
    if (payload) return payload;
  }
  return null;
}
