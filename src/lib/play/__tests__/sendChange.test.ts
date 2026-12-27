/** A DM role's changes on a player's sheet reach the owner, also after one could not be sent */
import { describe, expect, it, vi } from 'vitest';
import type { PlayRequestBody } from '../requests';
import { sendChange } from '../sendChange';
import { emptyPlayState, type CharacterPlayState } from '../state';

const start = emptyPlayState();
const sender = () => vi.fn<(body: PlayRequestBody) => Promise<void>>(async () => undefined);

describe('sendChange', () => {
  it('sends only what changed since the last request, and nothing without a change', async () => {
    const baseline: { current: CharacterPlayState | null } = { current: start };
    const send = sender();
    expect(await sendChange(baseline, { ...start, damage: 5 }, send, false, 1)).toBe(true);
    expect(await sendChange(baseline, { ...start, damage: 5, inspiration: true }, send, false, 2)).toBe(true);
    expect(await sendChange(baseline, { ...start, damage: 5, inspiration: true }, send, false, 3)).toBe(false);
    expect(send.mock.calls.map(([body]) => body)).toEqual([
      { kind: 'change', patch: { damage: 5 }, at: 1 },
      { kind: 'change', patch: { inspiration: true }, at: 2 },
    ]);
  });

  it('takes a change that could not be sent along with the next one', async () => {
    const baseline: { current: CharacterPlayState | null } = { current: start };
    const send = sender().mockRejectedValueOnce(new Error('offline'));
    await expect(sendChange(baseline, { ...start, damage: 5 }, send, false, 1)).rejects.toThrow('offline');
    await sendChange(baseline, { ...start, damage: 5, inspiration: true }, send, false, 2);
    expect(send.mock.lastCall?.[0]).toEqual({ kind: 'change', patch: { damage: 5, inspiration: true }, at: 2 });
  });

  it('says when all of it only takes something back', async () => {
    const send = sender();
    await sendChange({ current: start }, { ...start, damage: 5 }, send, true, 1);
    expect(send.mock.lastCall?.[0]).toEqual({ kind: 'change', patch: { damage: 5 }, at: 1, back: true });
  });

  it('keeps a newer state of the owner as the one to measure from', async () => {
    const baseline: { current: CharacterPlayState | null } = { current: start };
    const newer = { ...start, tempHp: 3 };
    await expect(
      sendChange(baseline, { ...start, damage: 5 }, async () => {
        baseline.current = newer;
        throw new Error('offline');
      }),
    ).rejects.toThrow('offline');
    expect(baseline.current).toBe(newer);
  });
});
