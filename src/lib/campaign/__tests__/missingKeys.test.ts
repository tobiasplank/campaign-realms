/** What a campaign page says about missing keys and rows that don't open (missingKeys.ts) */
import { describe, expect, it, vi } from 'vitest';
import type { CampaignKeyKind } from '../../../types/database.types';
import { hasUnreadRows, missingKeys, noteKeys, noteRow, noteRows, onKeysArrived, onMissingKeys, setPageCampaign } from '../missingKeys';

/** The keys of a member; those that wait are not held */
const found = (waiting: CampaignKeyKind[], broken: CampaignKeyKind[] = [], version = 1, lost: CampaignKeyKind[] = [], held: CampaignKeyKind[] = []) => ({
  keys: { ...(waiting.includes('campaign') ? {} : { campaign: { version } }), ...(waiting.includes('dm') ? {} : { dm: { version } }) },
  waiting,
  broken,
  lost,
  held,
  gone: [],
});

describe('missingKeys', () => {
  it('tells of the campaign of the page only, and of every change once', () => {
    const heard = vi.fn();
    const stop = onMissingKeys(heard);
    noteKeys('here', found(['dm']));
    expect(missingKeys()).toBeNull();
    setPageCampaign('here');
    expect([missingKeys(), missingKeys('dm'), missingKeys('campaign')]).toEqual(['waiting', 'waiting', null]);
    noteKeys('elsewhere', found(['campaign'], ['campaign']));
    expect(missingKeys()).toBe('waiting');
    noteKeys('here', found(['campaign', 'dm'], ['dm']));
    expect(missingKeys()).toBe('broken');
    heard.mockClear();
    noteKeys('here', found(['dm', 'campaign'], ['dm']));
    expect(heard).not.toHaveBeenCalled();
    noteKeys('here', found(['dm', 'campaign'], [], 1, ['dm']));
    expect([missingKeys(), missingKeys('campaign')]).toEqual(['lost', 'waiting']);
    noteKeys('here', { ...found(['dm', 'campaign']), gone: ['dm'] });
    expect([missingKeys(), missingKeys('campaign')]).toEqual(['gone', 'waiting']);
    noteKeys('here', found(['dm', 'campaign'], [], 1, [], ['dm']));
    expect([missingKeys(), missingKeys('campaign')]).toEqual(['held', 'waiting']);
    noteKeys('here', found(['dm', 'campaign'], ['campaign'], 1, [], ['dm']));
    expect(missingKeys()).toBe('broken');
    heard.mockClear();
    noteKeys('here', found([]));
    expect([missingKeys(), heard.mock.calls.length]).toEqual([null, 1]);
    stop();
  });

  it('says once that a key arrived, for each key, and not when it stays away', () => {
    setPageCampaign('there');
    const arrived = vi.fn();
    const stop = onKeysArrived(arrived);
    noteKeys('there', found(['campaign', 'dm']));
    noteKeys('there', found(['campaign', 'dm'], ['dm']));
    noteKeys('elsewhere', found([]));
    expect(arrived).not.toHaveBeenCalled();
    noteKeys('there', found(['dm'], ['dm']));
    expect(arrived.mock.calls).toEqual([['there']]);
    noteKeys('there', found([]));
    noteKeys('there', found([]));
    expect(arrived).toHaveBeenCalledTimes(2);
    stop();
  });

  it('counts a replaced key as a new one, at once or after a wait, but not the first look', () => {
    setPageCampaign('changing');
    const arrived = vi.fn();
    const stop = onKeysArrived(arrived);
    noteKeys('changing', found([], [], 1));
    expect(arrived).not.toHaveBeenCalled();
    noteKeys('changing', found([], [], 2));
    expect(arrived).toHaveBeenCalledTimes(1);
    noteKeys('changing', found(['campaign', 'dm']));
    expect(arrived).toHaveBeenCalledTimes(1);
    noteKeys('changing', found([], [], 3));
    expect(arrived).toHaveBeenCalledTimes(2);
    stop();
  });
});

describe('rows that do not open', () => {
  it('are known by kind until they open or are gone', () => {
    setPageCampaign('rows');
    noteRow('rows', 'a', 'world', false);
    noteRow('rows', 'b', 'shop', false);
    noteRow('rows', 'c', 'quest', true);
    noteRow('elsewhere', 'd', 'quest', false);
    expect([hasUnreadRows(['world']), hasUnreadRows(['shop', 'quest']), hasUnreadRows(['quest'])]).toEqual([true, true, false]);
    noteRow('rows', 'a', 'world', true);
    expect(hasUnreadRows(['world'])).toBe(false);
    noteRows('rows', ['world'], new Set());
    expect(hasUnreadRows(['shop'])).toBe(true);
    noteRows('rows', ['shop'], new Set());
    expect(hasUnreadRows(['shop'])).toBe(false);
  });
});
