import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What the server holds of the other member's character, and what was loaded for it */
const { server } = vi.hoisted(() => ({ server: { play: {} as unknown, keyVersion: 1, loads: 0 } }));
vi.mock('../../characters/client', () => ({ fetchCampaignState: async () => ({ keyVersion: server.keyVersion, sections: { state: 'new' } }) }));
vi.mock('../../characters/sharing', () => ({ openGrantedSection: async () => ({ ok: true, value: server.play }) }));
vi.mock('../initiative', () => ({
  loadCharacterSheets: async ({ shared }: { shared: { id: string; sections: object }[] }) => {
    server.loads++;
    return new Map(shared.map((record) => [record.id, { record }]));
  },
}));

import { campaignPlaySheet } from '../../items/carried';
import { emptyPlayState, type CharacterPlayState } from '../../play/state';
import { fighterBuild, ref, srd } from '../../rules/srd521/__tests__/fixtures';
import { newestOnly, renewedSheet, rewear, wears } from '../wornSheets';

const build = fighterBuild();
const mail = ref('item', 'chain-mail');
const wearing: CharacterPlayState = { ...emptyPlayState(), equipped: { chest: { ref: mail } } };
const undressed: CharacterPlayState = { ...emptyPlayState(), equipped: {} };
const derived = { build, revision: 1, content: srd, play: wearing, sheet: campaignPlaySheet(build, srd, { play: wearing }) };

describe('sheets of a fight as the characters stand there now', () => {
  it('follows armor put off and on again', () => {
    expect(derived.sheet.armorClass).toMatchObject({ value: 17, armor: mail });
    const without = rewear(derived, undressed);
    expect(without.sheet.armorClass).toMatchObject({ value: 12, armor: null });
    expect(rewear(without, wearing).sheet.armorClass).toMatchObject({ value: 17, armor: mail });
  });

  it('stays the same sheet while only hit points and slots change', () => {
    const hurt = { ...wearing, damage: 5, tempHp: 3 };
    expect(wears(derived, hurt)).toBe(true);
    expect(rewear(derived, hurt)).toBe(derived);
  });
});

describe('what a character of another member wears', () => {
  const record = { id: 'c', publicId: 'p', keyVersion: 1, owner: { signingKeys: null }, sections: { sheet: 'sheet', state: 'old' } } as unknown as Parameters<typeof renewedSheet>[1];
  const input = { campaignId: 'campaign' } as Parameters<typeof renewedSheet>[0];
  beforeEach(() => Object.assign(server, { play: wearing, keyVersion: 1, loads: 0 }));

  it('reads the inventory only when something was put on or off', async () => {
    server.play = { ...wearing, damage: 4 };
    expect(await renewedSheet(input, record, derived)).toBeNull();
    expect(server.loads).toBe(0);
    server.play = undressed;
    expect(await renewedSheet(input, record, derived)).toMatchObject({ record: { id: 'c', sections: { sheet: 'sheet', state: 'new' } } });
    expect(server.loads).toBe(1);
  });

  it('leaves a character under new keys to the next page load', async () => {
    Object.assign(server, { play: undressed, keyVersion: 2 });
    expect(await renewedSheet(input, record, derived)).toBeNull();
  });
});

it('leaves out an answer that a later one overtook', async () => {
  const newest = newestOnly<string>();
  let late = (_: string) => {};
  const first = newest(new Promise((resolve) => (late = resolve)));
  expect(await newest(Promise.resolve('new'))).toBe('new');
  late('old');
  expect(await first).toBeNull();
  // A failed one doesn't hold back the next
  await expect(newest(Promise.reject(new Error('offline')))).rejects.toThrow('offline');
  expect(await newest(Promise.resolve('next'))).toBe('next');
});
