/** The first play state of a character that was stored outside its own page: DM roles get to read it */
import { beforeEach, expect, it, vi } from 'vitest';
import type { Identity } from '../../crypto/identity';
import { CharacterApiError } from '../client';
import { shareState } from '../shareState';
import { isStateShared, PLAY_STATE_SHARE, type CharacterRecord } from '../wire';

const shareSection = vi.hoisted(() => vi.fn());
vi.mock('../sharing', () => ({ shareSection }));
vi.mock('../../campaign/keys', () => ({ ensureCampaignKeys: async () => 'keys' }));

const record = { id: 'bram', shares: [] } as unknown as CharacterRecord;
const identity = { userId: 'u' } as Identity;
beforeEach(() => void shareSection.mockReset().mockResolvedValue(undefined));

it('gives DM roles the play state', async () => {
  await shareState('c', record, identity);
  expect(shareSection).toHaveBeenCalledWith(record, PLAY_STATE_SHARE, 'keys', identity);
});

it('is done when another page shared it first, and tells of any other failure', async () => {
  shareSection.mockRejectedValueOnce(new CharacterApiError(409, 'shared'));
  await expect(shareState('c', record, identity)).resolves.toBeUndefined();
  shareSection.mockRejectedValueOnce(new CharacterApiError(500, 'down'));
  await expect(shareState('c', record, identity)).rejects.toThrow('down');
});

it('knows whether the play state is shared', () => {
  expect(isStateShared(record)).toBe(false);
  expect(isStateShared({ shares: [{ section: 'sheet', recipientKind: 'campaign_gm' }] })).toBe(false);
  expect(isStateShared({ shares: [{ section: 'state', recipientKind: 'campaign_gm' }] })).toBe(true);
});
