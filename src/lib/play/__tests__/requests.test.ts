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

describe('choices after a rest', () => {
  const spells = { 'class.spells': ['srd:spell:bless'] };
  const mastery = { 'class.feature.weapon-mastery.weapons': ['srd:item:longsword'] };

  it('sends the first choice as one entry, so what the owner chose in another list meanwhile stays', () => {
    const none = emptyPlayState();
    const { patch, merge } = playPatch(none, { ...none, restChoices: spells });
    expect({ patch, merge }).toEqual({ patch: {}, merge: { restChoices: spells } });
    expect(applyPlayPatch({ ...none, restChoices: mastery }, patch, merge)?.restChoices).toEqual({ ...mastery, ...spells });
    expect(applyPlayPatch(none, patch, merge)?.restChoices).toEqual(spells);
  });

  it('takes back only its own entries, and the map goes when it is empty', () => {
    const chosen = { ...emptyPlayState(), restChoices: spells };
    const { patch, merge } = playPatch(chosen, emptyPlayState());
    expect({ patch, merge }).toEqual({ patch: {}, merge: { restChoices: { 'class.spells': null } } });
    expect(applyPlayPatch({ ...chosen, restChoices: { ...spells, ...mastery } }, patch, merge)?.restChoices).toEqual(mastery);
    expect(applyPlayPatch(chosen, patch, merge)).toEqual(emptyPlayState());
  });
});

describe('roll asks', () => {
  it('accepts d20 and formula rolls and rejects anything else', () => {
    expect(parseRollAsk({ type: 'd20', kind: 'check', label: 'Strength check', modifier: -1, ability: 'str' })).toEqual({ type: 'd20', kind: 'check', label: 'Strength check', modifier: -1, ability: 'str' });
    expect(parseRollAsk({ type: 'formula', kind: 'damage', label: 'Dagger', formula: '1d4+3', critical: true })).toMatchObject({ formula: '1d4+3', critical: true });
    expect(parseRollAsk({ type: 'formula', kind: 'damage', label: 'x', formula: 'alert(1)' })).toBeNull();
    const stealth = { type: 'd20', kind: 'skill', label: 'Stealth', modifier: 5, ability: 'dex', skill: 'stealth' };
    expect(parseRollAsk(stealth)).toEqual(stealth);
    expect(parseRollAsk({ ...stealth, skill: 'juggling' })).toBeNull();
    expect(parseRollAsk({ ...stealth, kind: 'save' })).toBeNull();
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
  const hit = { seq: 3, born: 3, rev: 5, change: 'damage' as const, amount: 9, critical: false };
  const result = { effects: [hit], pauses: [4], reported: 0, seq: 12 };
  const read = async (body: object) => {
    const key = generateRawAesKey();
    return openPlayRequest(key, CHARACTER, 1, await stored(key, { kind: 'change', patch: {}, at: 1000, ...body } as Parameters<typeof sealPlayRequest>[4]), 1000);
  };

  it('arrive as the changes of the fight, and only whole', async () => {
    expect(await read({ fight: ID, result })).toMatchObject({ fight: ID, result });
    const edit = { fought: { ...values, damage: 9 }, to: { ...values, damage: 7 } };
    expect(await read({ fight: ID, result: { ...result, edit } })).toMatchObject({ result: { edit } });
    const effects = [
      { ...hit, voided: true, attack: true },
      { seq: 4, born: 4, rev: 4, change: 'condition', condition: 'prone', on: false },
      { seq: 5, born: 5, rev: 5, change: 'exhaustion', chased: true },
      { seq: 6, born: 6, rev: 6, change: 'revive', amount: 5, lower: true },
      { seq: 7, born: 7, rev: 7, change: 'deathsave', die: 12 },
      { seq: 8, born: 8, rev: 8, change: 'set', hp: 0, temp: 2, deathSaves: { successes: 1, failures: 2 }, lower: false },
    ];
    expect(await read({ fight: ID, result: { ...result, effects } })).toMatchObject({ result: { effects } });
    expect(await read({ result })).toBeNull();
    const refused = [
      { ...result, extra: 1 },
      { ...result, seq: -1 },
      { ...result, pauses: ['4'] },
      { ...result, edit: { fought: values } },
      { ...result, edit: { ...edit, to: { ...values, exhaustion: 9 } } },
      { effects: [hit], pauses: [], seq: 12 },
      ...[{ ...hit, amount: -1 }, { ...hit, pid: 'bram' }, { ...hit, change: 'curse' }, { ...effects[4], die: 21 }, { ...effects[5], deathSaves: { successes: 4, failures: 0 } }].map((effect) => ({ ...result, effects: [effect] })),
    ];
    for (const item of refused) expect(await read({ fight: ID, result: item })).toBeNull();
  });
});
