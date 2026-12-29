/** The watch over the characters of an open encounters page: one look at a time, nothing lost meanwhile (feedback of 2026-12-29). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignCharacterRecord } from '../../characters/wire';

const answers = vi.hoisted(() => ({ outline: vi.fn(), records: vi.fn(), own: vi.fn() }));
vi.mock('../../characters/client', () => ({ fetchCharacterOutline: answers.outline, fetchCampaignRecords: answers.records, fetchOwnCharacters: answers.own }));

import { characterWatch, type PageCharacters } from '../newerCharacters';

const record = (id: string, sheet: number) =>
  ({ id, status: 'complete', keyVersion: 1, campaignId: 'campaign', owner: { id: 'other' }, sections: { card: { envelope: { revision: 1 } }, sheet: { envelope: { revision: sheet } } } }) as unknown as CampaignCharacterRecord;
const outline = (id: string, sheet: number, state = 0) => ({ id, status: 'complete', keyVersion: 1, card: 1, sheet, state });

function page(busy: () => boolean = () => false) {
  const seen = { held: { records: [record('a', 1)], ownRecords: [] } as PageCharacters, plays: [] as ReadonlyMap<string, number>[] };
  const look = characterWatch('campaign', 'me', { held: () => seen.held, onPlays: (plays) => seen.plays.push(plays), onNewer: (next) => (seen.held = next), busy });
  return { seen, look };
}

describe('the watch over the characters of a fight page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    answers.own.mockResolvedValue([]);
  });

  it('loads nothing more when only a play state was stored, and says which', async () => {
    answers.outline.mockResolvedValue([outline('a', 1, 4)]);
    const { seen, look } = page();
    await look();
    await look();
    expect(answers.records).not.toHaveBeenCalled();
    expect(seen.plays).toEqual([new Map([['a', 4]])]);
  });

  it('takes over a new sheet and a character that joined', async () => {
    answers.outline.mockResolvedValue([outline('a', 2), outline('b', 1)]);
    answers.records.mockResolvedValue([record('a', 2), record('b', 1)]);
    const { seen, look } = page();
    await look();
    expect(seen.held.records.map(({ id, sections }) => [id, sections.sheet?.envelope.revision])).toEqual([['a', 2], ['b', 1]]);
  });

  it('asks once more for a signal that came during a look', async () => {
    let open = (_: unknown) => {};
    answers.outline.mockReturnValueOnce(new Promise((resolve) => (open = resolve))).mockResolvedValue([outline('a', 2)]);
    answers.records.mockResolvedValue([record('a', 2)]);
    const { seen, look } = page();
    const first = look();
    await look();
    expect(answers.outline).toHaveBeenCalledTimes(1);
    open([outline('a', 1)]);
    await first;
    expect(answers.outline).toHaveBeenCalledTimes(2);
    expect(seen.held.records[0].sections.sheet?.envelope.revision).toBe(2);
  });

  it('tries again by itself, later each time, until it worked', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    answers.outline.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline')).mockResolvedValue([outline('a', 2)]);
    answers.records.mockResolvedValue([record('a', 2)]);
    const { seen, look } = page();
    await look();
    await vi.advanceTimersByTimeAsync(2000);
    expect(answers.outline).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4900);
    expect(answers.outline).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(100);
    expect(seen.held.records[0].sections.sheet?.envelope.revision).toBe(2);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(answers.outline).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it('waits while the page is busy, and looks again after a failed answer', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let busy = true;
    answers.outline.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([outline('a', 2)]);
    answers.records.mockResolvedValue([record('a', 2)]);
    const { seen, look } = page(() => busy);
    await look();
    const second = look();
    await vi.advanceTimersByTimeAsync(2000);
    expect(seen.held.records[0].sections.sheet?.envelope.revision).toBe(1);
    busy = false;
    await vi.advanceTimersByTimeAsync(1000);
    await second;
    expect(seen.held.records[0].sections.sheet?.envelope.revision).toBe(2);
    vi.useRealTimers();
  });
});
