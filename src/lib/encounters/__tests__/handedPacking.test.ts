import { describe, expect, it } from 'vitest';
import { packText, unpackText } from '../../crypto/packing';
import { base64ToBytes } from '../../crypto/encoding';
import { encryptAesGcm, generateRawAesKey } from '../../crypto/aes';
import { padPlaintext } from '../../crypto/padding';
import { openPlayRequest, sealPlayRequest, type PlayRequestBody } from '../../play/requests';
import { currentHp, emptyPlayState, type PlayLimits } from '../../play/state';
import type { DmEvent, EncounterEvent, PublicEvent } from '../events';
import { takeOver } from '../handedOver';
import { FightTooLongError, unpackHandedOver } from '../handedPacking';
import { fightResult, resultRequest } from '../result';

const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const FIGHT = '01a2425b-785b-7000-8000-0000000000e1';
const authority = { dmIds: new Set(['dm']), owners: new Map([[BRAM, 'player']]) };
const limits: PlayLimits = { maxHp: 30, conModifier: 2, slots: Array(9).fill(0), pact: null, hitDice: [], uses: [], freeCasts: [] };
const key = generateRawAesKey();

/** Bites and healing in turn, each attack corrected once; at the end the character dies */
function longFight(changes: number): PlayRequestBody {
  const list: (PublicEvent | DmEvent)[] = [
    { t: 'start', title: 'Siege' },
    { t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }, { pid: 'wolf', name: 'Wolf', side: 'enemies', kind: 'monster' }] },
  ];
  for (let index = 0; index < changes - 4; index++) {
    const amount = 3 + ((index * index * 7) % 11);
    if (index % 2 === 1) list.push({ t: 'pchp', pid: 'bram', change: 'heal', amount: amount + 4 });
    else {
      list.push({ t: 'attack', pid: 'wolf', target: 'bram', name: 'Bite', mode: 'normal', dice: [15], mod: 4, damage: { formula: '1d4 + 4', dice: [2], mod: 4 } });
      list.push({ t: 'resolve', attack: list.length, target: 'bram', outcome: 'hit', amount });
    }
  }
  list.push({ t: 'pchp', pid: 'bram', change: 'damage', amount: 30 });
  for (let hit = 0; hit < 3; hit++) list.push({ t: 'pchp', pid: 'bram', change: 'damage', amount: 1 });
  const events = list.map((event, index): EncounterEvent => ({ seq: index + 1, authorId: 'dm', scope: 'all', createdAt: '2026-12-22T10:00:00Z', event }));
  const result = fightResult(emptyPlayState(), limits, FIGHT, events, authority, BRAM);
  expect(result.after).toMatchObject({ hp: 0, failures: 3 });
  return resultRequest(result, FIGHT, list.length, result.after, 1000);
}
const seal = (body: PlayRequestBody) => sealPlayRequest(key, BRAM, 1, FIGHT, body);
const open = (sealed: { iv: string; ciphertext: string }) => openPlayRequest(key, BRAM, 1, { id: FIGHT, kind: 'change', keyVersion: 1, ...sealed, senderId: 'dm', createdAt: '' }, 1000);

describe('a long fight that is handed over', () => {
  it.each([[5, 1024], [400, 16384], [800, 16384]])('arrives whole with %i changes and dies the same death', async (changes, bytes) => {
    const sealed = await seal(longFight(changes));
    expect(base64ToBytes(sealed.ciphertext).length).toBe(bytes);
    const body = await open(sealed);
    if (body?.kind !== 'change' || !body.result) throw new Error('not opened');
    expect(body.result.effects).toHaveLength(changes);
    const taken = takeOver(emptyPlayState(), limits, FIGHT, body.result);
    expect([currentHp(taken, limits), taken.deathSaves.failures]).toEqual([0, 3]);
  });

  it('is refused before anything is sent when one request does not hold it', async () => {
    await expect(seal(longFight(2900))).rejects.toBeInstanceOf(FightTooLongError);
    await expect(seal(longFight(3100))).rejects.toBeInstanceOf(FightTooLongError);
  });

  it('is unreadable, not half read, when its bytes are none', async () => {
    const context = new TextEncoder().encode(`campaign-realms/play-request/v1|${BRAM}|1|change|${FIGHT}`);
    for (const bytes of [new Uint8Array([0, 0, 0, 9, 1]), padPlaintext(new Uint8Array([1, 2, 3])), padPlaintext(await packText('[1')), padPlaintext(await packText('[]'))]) expect(await open(await encryptAesGcm(key, bytes, context))).toBeNull();
  });

  it('stops unpacking at the limit', async () => {
    const blown = await packText(`"${' '.repeat(3_000_000)}"`);
    expect(blown.length).toBeLessThan(16_000);
    expect(await unpackHandedOver(blown)).toBeNull();
    const text = 'word '.repeat(100);
    expect(await unpackText(await packText(text), text.length)).toBe(text);
    expect(await unpackText(await packText(text), text.length - 1)).toBeNull();
  });
});
