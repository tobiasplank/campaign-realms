/** Going on although entries don't open: the consent holds only for the entries it was given for */
import { describe, expect, it } from 'vitest';
import { needsConsent, rereadUnread, unreadIds, unreadOf, type UnreadHolders } from '../distributionUnread';
import { InventoryError, partyHolder, sendOnTop, type UnreadState } from '../inventoryStore';
import type { StoredInventoryEntry } from '../inventoryWire';

const CHEST = partyHolder('chest');
const closed = (id: string, holder: { partyId?: string; characterId?: string } = { partyId: 'chest' }) => ({ entry: { id, partyId: null, characterId: null, ...holder } as unknown as StoredInventoryEntry, state: 'waiting' as UnreadState });
const read = (entries: ReturnType<typeof closed>[], damagedHolders: string[] = []) => unreadOf({ unread: entries, damagedHolders });

describe('entries that do not open', () => {
  it('are listed by holder, damaged once one of them never opens', () => {
    const unread = read([closed('a'), closed('b'), closed('c', { characterId: 'mira' })], [CHEST]);
    expect(unread.get(CHEST)).toEqual({ state: 'damaged', entryIds: ['a', 'b'] });
    expect(unread.get('mira')).toEqual({ state: 'waiting', entryIds: ['c'] });
  });

  it('of a former member wait for a DM, unless another one never opens', () => {
    const former = { ...closed('a'), state: 'unconfirmed' as const };
    expect(read([former, closed('b')], [CHEST]).get(CHEST)?.state).toBe('unconfirmed');
    expect(read([former, { ...closed('b'), state: 'damaged' }], [CHEST]).get(CHEST)?.state).toBe('damaged');
  });

  it('count only while they may change what the holder has', () => {
    const request = (id: string, status: string) => ({ entry: { ...closed(id).entry, status } as StoredInventoryEntry, state: 'waiting' as UnreadState });
    expect(read([request('a', 'declined'), request('b', 'withdrawn')]).size).toBe(0);
    expect(read([request('a', 'declined'), request('c', 'pending'), request('d', 'applied')]).get(CHEST)?.entryIds).toEqual(['c', 'd']);
  });

  it('are replaced for the holders read again and stay for the others', () => {
    const before = read([closed('a'), closed('c', { characterId: 'mira' })]);
    const after = rereadUnread(before, (holder) => holder === CHEST, read([]));
    expect([...after.keys()]).toEqual(['mira']);
  });

  it('ask only while something is taken from their holder', () => {
    const unread = read([closed('a')]);
    expect(needsConsent(unread, [], [])).toBe(false);
    expect(needsConsent(unread, ['mira'], [])).toBe(false);
    expect(needsConsent(unread, [CHEST], [])).toBe(true);
    expect(needsConsent(unread, [CHEST], unreadIds(unread, [CHEST]))).toBe(false);
  });
});

describe('an entry that turns up closed while saving', () => {
  /** Pressing "Save" as the wizard does: the steps validate first, a changed storage is read again */
  function wizard(start: UnreadHolders, found: UnreadHolders[]) {
    const state = { unread: start, accepted: [] as string[], sent: 0, number: 1, stored: 1 + found.length };
    const press = async () => {
      if (needsConsent(state.unread, [CHEST], state.accepted)) return 'asks';
      const sent = await sendOnTop(
        state.number,
        async (number) => {
          if (number !== state.stored) throw new InventoryError(409, 'changed', 'storage_changed');
          state.sent += 1;
        },
        async () => {
          state.number = state.stored;
          const next = found.shift() ?? read([]);
          state.unread = rereadUnread(state.unread, (holder) => holder === CHEST, next);
          return next.size > 0 ? null : state.number;
        },
      );
      return sent ? 'sent' : 'stopped';
    };
    return { state, press, accept: () => (state.accepted = unreadIds(state.unread, [CHEST])) };
  }

  it('is not sent by a second press, only after the member agreed', async () => {
    const { state, press, accept } = wizard(read([]), [read([closed('late')])]);
    expect([await press(), await press(), await press()]).toEqual(['stopped', 'asks', 'asks']);
    expect(state.sent).toBe(0);
    accept();
    expect(await press()).toBe('sent');
    expect(state.sent).toBe(1);
  });

  it('asks again although the member agreed to go on without another one', async () => {
    const { state, press, accept } = wizard(read([closed('early')]), [read([closed('early'), closed('late')])]);
    accept();
    expect([await press(), await press()]).toEqual(['stopped', 'asks']);
    expect(state.sent).toBe(0);
    accept();
    expect(await press()).toBe('sent');
  });
});
