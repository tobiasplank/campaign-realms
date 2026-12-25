import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropStashedDraft, readStashedDraft, stashDraft, type StashedDraft } from '../handoff';

const isText = (value: unknown): value is string => typeof value === 'string';
const draft: StashedDraft<string> = { campaignId: 'c', contentId: null, data: 'typed', step: 'combat', field: 'creature.gear' };

describe('the draft kept while a referenced entry is created', () => {
  beforeEach(() => {
    const stored = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value), removeItem: (key: string) => stored.delete(key) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('stays until the wizard shows it, so a failed opening loses nothing', () => {
    expect(stashDraft(draft)).toBe(true);
    expect(readStashedDraft('c', isText)).toEqual(draft);
    expect(readStashedDraft('c', isText)).toEqual(draft);
    dropStashedDraft();
    expect(readStashedDraft('c', isText)).toBeNull();
  });

  it('belongs to its campaign and is checked', () => {
    stashDraft(draft);
    expect(readStashedDraft('other', isText)).toBeNull();
    expect(readStashedDraft('c', (value): value is number => typeof value === 'number')).toBeNull();
  });
});
