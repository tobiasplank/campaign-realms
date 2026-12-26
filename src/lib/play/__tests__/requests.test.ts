import { describe, expect, it } from 'vitest';
import { generateRawAesKey } from '../../crypto/aes';
import { applyPlayPatch, openPlayRequest, parseRollAsk, playPatch, sealPlayRequest, PLAY_REQUEST_MAX_AGE_MS, type StoredPlayRequest } from '../requests';
import { emptyPlayState } from '../state';

const CHARACTER = '0190a000-0000-7000-8000-000000000001';
const ID = '0190a000-0000-7000-8000-0000000000aa';

async function stored(key: Uint8Array, body: Parameters<typeof sealPlayRequest>[4], overrides: Partial<StoredPlayRequest> = {}): Promise<StoredPlayRequest> {
  const sealed = await sealPlayRequest(key, CHARACTER, 1, ID, body);
  return { id: ID, kind: body.kind, keyVersion: 1, senderId: 'dm', createdAt: '', ...sealed, ...overrides };
}

describe('play patches', () => {
  it('holds only the changed top-level keys and applies them', () => {
    const before = emptyPlayState();
    const after = { ...before, damage: 3, inspiration: true };
    const { patch, merge } = playPatch(before, after);
    expect(Object.keys(patch).sort()).toEqual(['damage', 'inspiration']);
    expect(merge).toEqual({});
    expect(applyPlayPatch(before, patch, merge)).toEqual(after);
  });

  it('removes keys set to null and refuses invalid states', () => {
    const before = { ...emptyPlayState(), exhaustion: 2 };
    const { patch } = playPatch(before, emptyPlayState());
    expect(patch).toEqual({ exhaustion: null });
    expect(applyPlayPatch(before, patch)?.exhaustion).toBeUndefined();
    expect(applyPlayPatch(before, { damage: 'lots' })).toBeNull();
  });

  it('patches maps by entry, so a change keeps what the owner changed meanwhile in the same map', () => {
    const before = { ...emptyPlayState(), spentUses: { rages: 1 } };
    // The DM spends a Second Wind while the owner spent a Channel Divinity
    const { patch, merge } = playPatch(before, { ...before, spentUses: { rages: 1, 'second-wind': 1 } });
    expect(patch).toEqual({});
    expect(merge).toEqual({ spentUses: { 'second-wind': 1 } });
    const owner = { ...before, spentUses: { rages: 2, 'channel-divinity': 1 } };
    expect(applyPlayPatch(owner, patch, merge)?.spentUses).toEqual({ rages: 2, 'channel-divinity': 1, 'second-wind': 1 });
    // Removed entries, and maps that go when empty
    const worn = { ...emptyPlayState(), wear: { 'srd:item:longsword|good': 2 }, equipped: { mainHand: { ref: 'srd:item:longsword' } } };
    const cleared = playPatch(worn, { ...worn, wear: {}, equipped: {} });
    expect(cleared.merge).toEqual({ wear: { 'srd:item:longsword|good': null }, equipped: { mainHand: null } });
    const applied = applyPlayPatch(worn, cleared.patch, cleared.merge);
    expect(applied?.wear).toBeUndefined();
    expect(applied?.equipped).toEqual({});
    expect(applyPlayPatch(worn, {}, { damage: { a: 1 } } as never)).toBeNull();
  });
});

describe('roll asks', () => {
  it('accepts d20 and formula rolls and rejects anything else', () => {
    expect(parseRollAsk({ type: 'd20', kind: 'check', label: 'Strength check', modifier: -1, ability: 'str' })).toEqual({ type: 'd20', kind: 'check', label: 'Strength check', modifier: -1, ability: 'str' });
    expect(parseRollAsk({ type: 'formula', kind: 'damage', label: 'Dagger', formula: '1d4+3', critical: true })).toMatchObject({ formula: '1d4+3', critical: true });
    expect(parseRollAsk({ type: 'formula', kind: 'damage', label: 'x', formula: 'alert(1)' })).toBeNull();
    expect(parseRollAsk({ type: 'd20', kind: 'nope', label: 'x', modifier: 1 })).toBeNull();
    expect(parseRollAsk({ type: 'd20', kind: 'check', label: '', modifier: 1 })).toBeNull();
    // Only known keys; percent is a whole number
    expect(parseRollAsk({ type: 'd20', kind: 'check', label: 'x', modifier: 1, extra: true })).toBeNull();
    expect(parseRollAsk({ type: 'formula', kind: 'damage', label: 'x', formula: '1d4', modifier: 1 })).toBeNull();
    expect(parseRollAsk({ type: 'formula', kind: 'damage', label: 'x', formula: '1d4', percent: 50 })).toMatchObject({ percent: 50 });
    expect(parseRollAsk({ type: 'formula', kind: 'damage', label: 'x', formula: '1d4', percent: 12.5 })).toBeNull();
  });
});

describe('sealed requests', () => {
  it('open with the play state key and stay bound to kind, id and character', async () => {
    const key = generateRawAesKey();
    const body = { kind: 'change' as const, patch: { inspiration: true }, at: Date.now() };
    expect(await openPlayRequest(key, CHARACTER, 1, await stored(key, body))).toEqual(body);
    expect(await openPlayRequest(key, CHARACTER, 1, await stored(key, body, { kind: 'roll' }))).toBeNull();
    expect(await openPlayRequest(key, CHARACTER, 1, await stored(key, body, { id: '0190a000-0000-7000-8000-0000000000bb' }))).toBeNull();
    expect(await openPlayRequest(key, '0190a000-0000-7000-8000-000000000002', 1, await stored(key, body))).toBeNull();
    expect(await openPlayRequest(generateRawAesKey(), CHARACTER, 1, await stored(key, body))).toBeNull();
  });

  it('drops requests that are too old', async () => {
    const key = generateRawAesKey();
    const roll = { kind: 'roll' as const, roll: { type: 'd20' as const, kind: 'check' as const, label: 'Check', modifier: 0 }, at: Date.now() - PLAY_REQUEST_MAX_AGE_MS - 1000 };
    expect(await openPlayRequest(key, CHARACTER, 1, await stored(key, roll))).toBeNull();
  });

  it('keeps the result of a fight until the player comes back, unlike an ordinary change', async () => {
    const key = generateRawAesKey();
    const at = Date.now() - PLAY_REQUEST_MAX_AGE_MS - 1000;
    const change = { kind: 'change' as const, patch: { damage: 3 }, at };
    const fight = '0190a000-0000-7000-8000-0000000000cc';
    expect(await openPlayRequest(key, CHARACTER, 1, await stored(key, change))).toBeNull();
    expect(await openPlayRequest(key, CHARACTER, 1, await stored(key, { ...change, fight }))).toEqual({ ...change, fight });
    expect(await openPlayRequest(key, CHARACTER, 1, await stored(key, { ...change, fight: 'x' }))).toBeNull();
  });
});

describe('values handed over after a fight', () => {
  const values = { damage: 3, tempHp: 0, tempMax: 0, deathSaves: { successes: 0, failures: 0 }, conditions: [], exhaustion: 0 };
  const result = { from: values, fought: { ...values, damage: 9 }, to: { ...values, damage: 7 }, booked: 0, seq: 12 };
  const read = async (body: object) => {
    const key = generateRawAesKey();
    return openPlayRequest(key, CHARACTER, 1, await stored(key, { kind: 'change', patch: {}, at: 1000, ...body } as Parameters<typeof sealPlayRequest>[4]), 1000);
  };

  it('arrive with what they were read from, and only whole', async () => {
    expect(await read({ fight: ID, result })).toMatchObject({ fight: ID, result });
    expect(await read({ result })).toBeNull();
    expect(await read({ fight: ID, result: { ...result, extra: 1 } })).toBeNull();
    expect(await read({ fight: ID, result: { ...result, seq: -1 } })).toBeNull();
    expect(await read({ fight: ID, result: { ...result, to: { ...values, exhaustion: 9 } } })).toBeNull();
    expect(await read({ fight: ID, result: { from: values, fought: values, booked: 0, seq: 1 } })).toBeNull();
  });
});
