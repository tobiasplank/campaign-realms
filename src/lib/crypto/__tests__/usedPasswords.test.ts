import { describe, expect, it } from 'vitest';
import { isUsedPassword, openUsedPasswords, parseUsedPasswords, sealUsedPasswords, type UsedPasswords } from '../usedPasswords';

const NONE: UsedPasswords = { v: 1, passwords: [] };
const keys = (fill: number) => ({ x25519PrivateKey: Buffer.from(new Uint8Array(32).fill(fill)).toString('base64') });
const entry = { salt: `${'A'.repeat(22)}==`, digest: `${'A'.repeat(43)}=` };

describe('the last five vault passwords', () => {
  it('finds a password again, keeps five and opens only with the own keys', async () => {
    let used = NONE;
    let envelope = '';
    for (const password of ['one', 'two', 'three', 'four', 'five', 'six']) {
      envelope = await sealUsedPasswords(used, password, keys(1));
      used = await openUsedPasswords(envelope, keys(1));
    }
    expect(used.passwords).toHaveLength(5);
    expect(await isUsedPassword(used, 'two')).toBe(true);
    expect(await isUsedPassword(used, 'six')).toBe(true);
    expect(await isUsedPassword(used, 'one')).toBe(false);
    expect(envelope.length).toBeLessThan(4096);
    expect(await openUsedPasswords(envelope, keys(2))).toEqual(NONE);
  }, 60_000);

  it('starts anew without a readable list', async () => {
    expect(await openUsedPasswords(null, keys(1))).toEqual(NONE);
    expect(await openUsedPasswords('{}', keys(1))).toEqual(NONE);
  });

  it('reads only its own shape', () => {
    expect(parseUsedPasswords({ v: 1, passwords: [entry] })).toEqual({ v: 1, passwords: [entry] });
    for (const wrong of [null, { v: 2, passwords: [] }, { v: 1 }, { v: 1, passwords: [], extra: 1 }, { v: 1, passwords: Array(6).fill(entry) }, { v: 1, passwords: [{ ...entry, salt: 'A' }] }, { v: 1, passwords: [{ ...entry, note: 'x' }] }])
      expect(parseUsedPasswords(wrong)).toBeNull();
  });
});
