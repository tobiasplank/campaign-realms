/** An open sheet notices what happened to its character elsewhere */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ownChange, ownWatch } from '../ownWatch';
import type { CharacterHead } from '../wire';

const fetchCharacterHead = vi.hoisted(() => vi.fn());
vi.mock('../client', () => ({ fetchCharacterHead }));

const section = (revision: number) => ({ envelope: { revision } });
type Held = Parameters<typeof ownChange>[0];
const held = { id: 'bram', keyVersion: 2, campaignId: 'c', rekeyRequired: false, sections: { card: section(1), sheet: section(4) } } as unknown as Held;
const head: CharacterHead = { keyVersion: 2, campaignId: 'c', rekeyRequired: false, card: 1, sheet: 4, story: 0, npc: false };

describe('the change of an own character', () => {
  it('is none for the same or older revisions', () => {
    expect(ownChange(held, head)).toBe('none');
    expect(ownChange(held, { ...head, sheet: 3 })).toBe('none');
    expect(ownChange(held, { ...head, keyVersion: 1, sheet: 9 })).toBe('none');
  });

  it('is a newer section, also one written for the first time', () => {
    for (const patch of [{ card: 2 }, { sheet: 5 }, { story: 1 }]) expect(ownChange(held, { ...head, ...patch })).toBe('newer');
  });

  it('is a move with other keys, another campaign or a pending re-encryption', () => {
    for (const patch of [{ keyVersion: 3 }, { campaignId: null }, { campaignId: 'd' }, { rekeyRequired: true }]) expect(ownChange(held, { ...head, ...patch })).toBe('moved');
  });

  it('is an NPC when a DM role made it one, whatever else changed', () => {
    expect(ownChange(held, { ...head, keyVersion: 3, npc: true })).toBe('npc');
  });

  it('is gone when the character belongs to someone else', () => {
    expect(ownChange(held, null)).toBe('gone');
  });
});

describe('watching an own character', () => {
  const onLost = vi.fn();
  const onNewer = vi.fn(async () => undefined);
  const watch = () => ownWatch({ held: () => held, onLost, onNewer });
  beforeEach(() => {
    vi.clearAllMocks();
    fetchCharacterHead.mockReset().mockResolvedValue(head);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('asks once more for what changes while it asks', async () => {
    let answer: (value: CharacterHead) => void = () => undefined;
    fetchCharacterHead.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const look = watch();
    const first = look();
    await look();
    await look();
    expect(fetchCharacterHead).toHaveBeenCalledTimes(1);
    fetchCharacterHead.mockResolvedValue({ ...head, sheet: 5 });
    answer(head);
    await first;
    expect(fetchCharacterHead).toHaveBeenCalledTimes(2);
    expect(onNewer).toHaveBeenCalledTimes(1);
  });

  it('tells once that the character is gone', async () => {
    fetchCharacterHead.mockResolvedValue(null);
    const look = watch();
    await look();
    await look();
    expect(onLost.mock.calls).toEqual([['gone']]);
  });

  it('never takes a failed answer for a lost character', async () => {
    fetchCharacterHead.mockRejectedValueOnce(new Error('network'));
    const look = watch();
    await look();
    expect(onLost).not.toHaveBeenCalled();
    fetchCharacterHead.mockResolvedValue({ ...head, card: 2 });
    await look();
    expect(onNewer).toHaveBeenCalledTimes(1);
  });
});
