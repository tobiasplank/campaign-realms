/** A DM role's changes on a player's sheet reach the owner, also after one could not be sent */
import { describe, expect, it, vi } from 'vitest';
import type { PlayRequestBody } from '../requests';
import { sendChange, type Sent } from '../sendChange';
import { emptyPlayState } from '../state';

const start = emptyPlayState();
const sender = () => vi.fn<(body: PlayRequestBody) => Promise<void>>(async () => undefined);

describe('sendChange', () => {
  it('sends only what changed since the last request, and nothing without a change', async () => {
    const sent: { current: Sent | null } = { current: { shown: start, full: start } };
    const send = sender();
    expect(await sendChange(sent, { ...start, damage: 5 }, send, 1)).toBe(true);
    expect(await sendChange(sent, { ...start, damage: 5, inspiration: true }, send, 2)).toBe(true);
    expect(await sendChange(sent, { ...start, damage: 5, inspiration: true }, send, 3)).toBe(false);
    expect(send.mock.calls.map(([body]) => body)).toEqual([
      { kind: 'change', patch: { damage: 5 }, at: 1 },
      { kind: 'change', patch: { inspiration: true }, at: 2 },
    ]);
  });

  it('takes a change that could not be sent along with the next one', async () => {
    const sent: { current: Sent | null } = { current: { shown: start, full: start } };
    const send = sender().mockRejectedValueOnce(new Error('offline'));
    await expect(sendChange(sent, { ...start, damage: 5 }, send, 1)).rejects.toThrow('offline');
    await sendChange(sent, { ...start, damage: 5, inspiration: true }, send, 2);
    expect(send.mock.lastCall?.[0]).toEqual({ kind: 'change', patch: { damage: 5, inspiration: true }, at: 2 });
  });

  it('keeps a newer state of the owner as the one to measure from', async () => {
    const sent: { current: Sent | null } = { current: { shown: start, full: start } };
    const newer: Sent = { shown: { ...start, tempHp: 3 }, full: { ...start, tempHp: 3 } };
    await expect(
      sendChange(sent, { ...start, damage: 5 }, async () => {
        sent.current = newer;
        throw new Error('offline');
      }),
    ).rejects.toThrow('offline');
    expect(sent.current).toBe(newer);
  });
});
