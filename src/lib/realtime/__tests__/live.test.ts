import { describe, expect, it } from 'vitest';
import { mapLive } from '../../maps/drawing/live';
import { planLive } from '../../planning/live';
import { WindowLimiter, collabColorIndex, parseLivePacket, parseRelayedPacket } from '../live';

const CAMPAIGN = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const ENTRY = '01a240e4-26d7-79b3-b850-bfdd13a7bc1e';
const OTHER = '01a240e4-26d7-79b3-b850-bfdd13a7bc1f';
const SESSION = '0123456789abcdef';
const dmKey = new Uint8Array(32).fill(7);

describe('live packets', () => {
  it('seals and opens a packet only in its own context', async () => {
    for (const live of [planLive, mapLive]) {
      const key = await live.deriveKey(dmKey, CAMPAIGN, ENTRY);
      const packet = await live.seal(key, ENTRY, 'update', SESSION, 1, new Uint8Array([1, 2, 3]));
      expect(parseLivePacket(packet)).toEqual(packet);
      expect(await live.open(key, packet)).toEqual(new Uint8Array([1, 2, 3]));
      // Another type, session or key doesn't open it
      expect(await live.open(key, { ...packet, type: 'sync' })).toBeNull();
      expect(await live.open(key, { ...packet, session: 'fedcba9876543210' })).toBeNull();
      expect(await live.open(await live.deriveKey(dmKey, CAMPAIGN, OTHER), packet)).toBeNull();
    }
  });

  it('never opens packets of one module in another', async () => {
    const [planKey, mapKey] = [await planLive.deriveKey(dmKey, CAMPAIGN, ENTRY), await mapLive.deriveKey(dmKey, CAMPAIGN, ENTRY)];
    const packet = await planLive.seal(planKey, ENTRY, 'update', SESSION, 1, new Uint8Array([1]));
    expect(await mapLive.open(mapKey, packet)).toBeNull();
    // Neither the key nor the context alone would let it through
    expect(await planLive.open(mapKey, packet)).toBeNull();
    expect(await mapLive.open(planKey, packet)).toBeNull();
  });

  it('opens a planning packet sealed before the channel was shared', async () => {
    // Made with the code of 2026-12-27; installed assistants still seal like this
    const packet = parseLivePacket({ entry: '01a27d81-6694-74d5-b222-a37b62703518', type: 'update', session: SESSION, v: 3, iv: '1w+U9viOMwIsrq/6', data: 'NnQlZHLwG2B0zZuZkzvZBF42a+Q=' });
    expect(packet && (await planLive.open(await planLive.deriveKey(dmKey, CAMPAIGN, packet.entry), packet))).toEqual(new Uint8Array([1, 2, 3, 250]));
  });

  it('rejects malformed packets and needs a sender on relayed ones', () => {
    const base = { entry: ENTRY, type: 'update', session: SESSION, v: 1, iv: 'AAAAAAAAAAAAAAAA', data: 'AAAA' };
    expect(parseLivePacket(base)).not.toBeNull();
    expect(parseLivePacket({ ...base, type: 'other' })).toBeNull();
    expect(parseLivePacket({ ...base, session: 'short' })).toBeNull();
    expect(parseLivePacket({ ...base, data: '' })).toBeNull();
    expect(parseLivePacket({ ...base, type: 'bye', iv: '', data: '' })).not.toBeNull();
    expect(parseLivePacket({ ...base, data: 'A'.repeat(600_004) })).toBeNull();
    expect(parseRelayedPacket(base)).toBeNull();
    expect(parseRelayedPacket({ ...base, from: OTHER })?.from).toBe(OTHER);
  });

  it('limits packets per window', () => {
    const limiter = new WindowLimiter(2, 1000);
    expect([limiter.allow('u', 0), limiter.allow('u', 1), limiter.allow('u', 2), limiter.allow('u', 1000)]).toEqual([true, true, false, true]);
  });

  it('limits sizes per window', () => {
    const limiter = new WindowLimiter(100, 1000);
    expect([limiter.allow('u', 0, 60), limiter.allow('u', 1, 40), limiter.allow('u', 2, 1), limiter.allow('u', 1000, 100), limiter.allow('v', 0, 101)]).toEqual([true, true, false, true, false]);
  });

  it('gives every user a stable color slot', () => {
    expect(collabColorIndex(ENTRY)).toBe(collabColorIndex(ENTRY));
    expect(collabColorIndex(ENTRY)).toBeGreaterThanOrEqual(1);
    expect(collabColorIndex(ENTRY)).toBeLessThanOrEqual(6);
  });
});
