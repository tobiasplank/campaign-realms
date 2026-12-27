import { describe, expect, it } from 'vitest';
import { saveLive, SeenTexts, type LiveSession } from '../liveSave';
import type { PlanEntryPayload } from '../entry';
import type { OpenPlanEntry } from '../store';

const payloadOf = (text: string, more: Partial<PlanEntryPayload> = {}) => ({ title: 'T', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }, played: false, ...more }) as unknown as PlanEntryPayload;
const entryOf = (revision: number, text: string, more: Partial<PlanEntryPayload> = {}) => ({ id: 'e', payload: payloadOf(text, more), handle: { revision } }) as unknown as OpenPlanEntry;

/** A server with one stored entry that refuses a save on another version */
function server(stored: OpenPlanEntry) {
  const state = { stored };
  return {
    state,
    save: async (payload: PlanEntryPayload, previous: OpenPlanEntry) => {
      if (previous.handle.revision !== state.stored.handle.revision) throw new Error('409');
      state.stored = { ...state.stored, payload, handle: { ...state.stored.handle, revision: previous.handle.revision + 1 } };
      return state.stored;
    },
    fresh: async () => state.stored,
    isConflict: (err: unknown) => err instanceof Error && err.message === '409',
  };
}
const holding = (revision: number): LiveSession => ({ settle: async () => 'ready', knows: () => revision, hears: async (stored) => stored <= revision, saved: async () => undefined });
const seenOf = (...entries: OpenPlanEntry[]) => {
  const seen = new SeenTexts();
  entries.forEach((entry) => seen.note(entry));
  return seen;
};

describe('saving a text written together', () => {
  it('replaces a version the document holds and keeps its check mark', async () => {
    const { state, ...rest } = server(entryOf(5, 'by B', { played: true }));
    const entry = entryOf(3, 'old');
    const saved = await saveLive({ ...rest, payload: payloadOf('by A and B'), entry, live: holding(5), seen: seenOf(entry) });
    expect(saved.handle.revision).toBe(6);
    expect(state.stored.payload).toEqual(payloadOf('by A and B', { played: true }));
  });

  it('is a conflict when the document does not hold the stored version', async () => {
    const { state, ...rest } = server(entryOf(5, 'by B'));
    const entry = entryOf(3, 'old');
    await expect(saveLive({ ...rest, payload: payloadOf('mine'), entry, live: holding(3), seen: seenOf(entry) })).rejects.toThrow('409');
    // Also when the page opened the newer version but joined an older text
    await expect(saveLive({ ...rest, payload: payloadOf('mine'), entry: entryOf(5, 'by B'), live: holding(3), seen: seenOf(entryOf(5, 'by B')) })).rejects.toThrow('409');
    expect(state.stored.handle.revision).toBe(5);
  });

  it('saves again when its own first save arrived without an answer', async () => {
    const { state, ...rest } = server(entryOf(4, 'mine'));
    const entry = entryOf(3, 'old');
    await saveLive({ ...rest, payload: payloadOf('mine'), entry, live: holding(3), seen: seenOf(entry) });
    expect(state.stored.handle.revision).toBe(5);
  });

  it('goes on when only a check mark changed since', async () => {
    const { state, ...rest } = server(entryOf(4, 'old', { played: true }));
    const entry = entryOf(3, 'old');
    await saveLive({ ...rest, payload: payloadOf('mine'), entry, live: holding(3), seen: seenOf(entry) });
    expect(state.stored.payload).toEqual(payloadOf('mine', { played: true }));
  });

  it('passes other errors on', async () => {
    const { state: _state, ...rest } = server(entryOf(3, 'old'));
    const entry = entryOf(3, 'old');
    await expect(saveLive({ ...rest, save: async () => Promise.reject(new Error('down')), payload: payloadOf('mine'), entry, live: holding(3), seen: seenOf(entry) })).rejects.toThrow('down');
  });
});
