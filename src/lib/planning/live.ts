/**
 * Live co-editing of planning entries (phase R): the wire format shared by
 * browser and server, and the encryption of the packets.
 *
 * Browsers exchange Yjs updates and awareness (cursor) states of one entry.
 * Every packet is sealed with AES-256-GCM under a key derived from the DM
 * key for that entry, so the server only relays opaque bytes: it sees the
 * entry id, the packet type, sizes and timing, never text or cursors. The
 * server adds `from`, the sender's verified user id; avatars are shown from
 * that, never from what a packet claims.
 */
import { decryptAesGcm, encryptAesGcm, importAesKey } from '../crypto/aes';
import { hkdfSha256 } from '../crypto/kdf';
import { utf8ToBytes } from '../crypto/encoding';
import { isObject, UUID } from '../validate';

export const LIVE_TYPES = ['hello', 'sync', 'update', 'awareness', 'bye'] as const;
export type LiveType = (typeof LIVE_TYPES)[number];

/** Base64 length limits; a full sync of a long entry is the largest packet */
export const LIVE_LIMITS = { data: 600_000, iv: 24 } as const;

export interface LivePacket {
  entry: string;
  type: LiveType;
  /** Random id of the sending editor (one per open form) */
  session: string;
  /** Version of the DM key the packet is sealed with */
  v: number;
  /** 'bye' carries no data */
  iv: string;
  data: string;
}

/** A packet as the server relays it */
export interface RelayedPacket extends LivePacket {
  from: string;
}

const SESSION = /^[0-9a-f]{16}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export function parseLivePacket(value: unknown): LivePacket | null {
  if (!isObject(value)) return null;
  const { entry, type, session, v, iv, data } = value;
  if (typeof entry !== 'string' || !UUID.test(entry)) return null;
  if (!LIVE_TYPES.includes(type as LiveType)) return null;
  if (typeof session !== 'string' || !SESSION.test(session)) return null;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) return null;
  if (typeof iv !== 'string' || iv.length > LIVE_LIMITS.iv || !BASE64.test(iv)) return null;
  if (typeof data !== 'string' || data.length > LIVE_LIMITS.data || !BASE64.test(data)) return null;
  if (type !== 'bye' && (!iv || !data)) return null;
  return { entry: entry.toLowerCase(), type: type as LiveType, session, v, iv, data };
}

export function parseRelayedPacket(value: unknown): RelayedPacket | null {
  const packet = parseLivePacket(value);
  if (!packet || !isObject(value) || typeof value.from !== 'string' || !UUID.test(value.from)) return null;
  return { ...packet, from: value.from.toLowerCase() };
}

export function newLiveSession(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Key for one entry's packets, derived from the DM key */
export async function deriveLiveKey(dmKey: Uint8Array, campaignId: string, entryId: string): Promise<CryptoKey> {
  const raw = await hkdfSha256(dmKey, utf8ToBytes(`campaign-realms:${campaignId.toLowerCase()}`), utf8ToBytes(`plan-live:v1:${entryId.toLowerCase()}`));
  return importAesKey(raw);
}

/** Binds a packet to its entry, type and sender session */
const contextOf = (entry: string, type: LiveType, session: string) => utf8ToBytes(`plan-live:v1:${entry.toLowerCase()}:${type}:${session}`);

export async function sealLive(key: CryptoKey, entry: string, type: Exclude<LiveType, 'bye'>, session: string, version: number, bytes: Uint8Array): Promise<LivePacket> {
  const sealed = await encryptAesGcm(key, bytes, contextOf(entry, type, session));
  return { entry: entry.toLowerCase(), type, session, v: version, iv: sealed.iv, data: sealed.ciphertext };
}

/** The packet's bytes; null when it doesn't open (other key, other context, tampered) */
export async function openLive(key: CryptoKey, packet: LivePacket): Promise<Uint8Array | null> {
  if (packet.type === 'bye') return new Uint8Array();
  try {
    return await decryptAesGcm(key, { iv: packet.iv, ciphertext: packet.data }, contextOf(packet.entry, packet.type, packet.session));
  } catch {
    return null;
  }
}

/** Index 1..6 of the `--realm-collab-*` color of a user */
export function collabColorIndex(userId: string): number {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (hash % 6) + 1;
}

/** Fixed-window rate limit per key (server side, one process) */
export class WindowLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** `amount` is what this call adds: 1 when calls are counted, a length when sizes are */
  allow(key: string, now = Date.now(), amount = 1): boolean {
    const current = this.windows.get(key);
    if (!current || now - current.start >= this.windowMs) {
      this.windows.set(key, { start: now, count: amount });
      if (this.windows.size > 5000) this.prune(now);
      return amount <= this.limit;
    }
    current.count += amount;
    return current.count <= this.limit;
  }

  /** How many keys it remembers */
  get size(): number {
    return this.windows.size;
  }

  /** Forgets every key whose window is over */
  prune(now = Date.now()): void {
    for (const [key, window] of this.windows) if (now - window.start >= this.windowMs) this.windows.delete(key);
  }
}
