/** What a campaign page says about missing keys (missingKeys.ts) */
import { describe, expect, it, vi } from 'vitest';
import { missingKeys, noteKeys, onKeysArrived, onMissingKeys, setPageCampaign } from '../missingKeys';

describe('missingKeys', () => {
  it('tells of the campaign of the page only, and of every change once', () => {
    const heard = vi.fn();
    const stop = onMissingKeys(heard);
    noteKeys('here', { waiting: ['dm'], broken: [] });
    expect(missingKeys()).toBeNull();
    setPageCampaign('here');
    expect([missingKeys(), missingKeys('dm'), missingKeys('campaign')]).toEqual(['waiting', 'waiting', null]);
    noteKeys('elsewhere', { waiting: ['campaign'], broken: ['campaign'] });
    expect(missingKeys()).toBe('waiting');
    noteKeys('here', { waiting: ['campaign', 'dm'], broken: ['dm'] });
    expect(missingKeys()).toBe('broken');
    heard.mockClear();
    noteKeys('here', { waiting: ['dm', 'campaign'], broken: ['dm'] });
    expect(heard).not.toHaveBeenCalled();
    noteKeys('here', { waiting: [], broken: [] });
    expect([missingKeys(), heard.mock.calls.length]).toEqual([null, 1]);
    stop();
  });

  it('says once that a key arrived, for each key, and not when it stays away', () => {
    setPageCampaign('there');
    const arrived = vi.fn();
    const stop = onKeysArrived(arrived);
    noteKeys('there', { waiting: ['campaign', 'dm'], broken: [] });
    noteKeys('there', { waiting: ['campaign', 'dm'], broken: ['dm'] });
    noteKeys('elsewhere', { waiting: [], broken: [] });
    expect(arrived).not.toHaveBeenCalled();
    noteKeys('there', { waiting: ['dm'], broken: ['dm'] });
    expect(arrived.mock.calls).toEqual([['there']]);
    noteKeys('there', { waiting: [], broken: [] });
    noteKeys('there', { waiting: [], broken: [] });
    expect(arrived).toHaveBeenCalledTimes(2);
    stop();
  });
});
