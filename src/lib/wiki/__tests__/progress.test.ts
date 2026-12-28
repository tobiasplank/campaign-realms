import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import type { WikiDoc } from '../doc';
import { newWikiPayload } from '../entry';

const saved = vi.fn();
vi.mock('../../campaignContent/client', async (original) => ({
  ...(await original<typeof import('../../campaignContent/client')>()),
  saveCampaignContent: (_kinds: unknown, input: unknown) => saved(input),
}));
const { newProgress, saveWikiEntry } = await import('../store');
const { ContentRequestError } = await import('../../campaignContent/client');

const ENTRY = '01a24300-0000-7000-8000-0000000000e1';
const secret: WikiDoc = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Secret.', marks: [{ type: 'secret', attrs: { fid: '01a24300-0000-7000-8000-000000000001', audience: 'gm', veil: 'hidden' } }] }] }],
};
const progressAfter = async (): Promise<boolean> => {
  const progress = newProgress();
  const recipients = { characters: [], memberships: [], publicKeys: [] };
  await saveWikiEntry({ campaignId: 'c1', payload: { ...newWikiPayload(ENTRY, 'Edda'), doc: secret }, visibility: 'party', previous: null, id: ENTRY, reserved: new Set(), progress }, recipients, {} as CampaignKeys, {} as Identity).catch(() => undefined);
  return progress.stored;
};

beforeEach(() => void saved.mockReset().mockResolvedValue({ id: ENTRY }));

/** The editor removes new images on "Cancel" only while this is false */
describe('whether an entry may name the images of its form', () => {
  it('surely not when the first row was refused', async () => {
    saved.mockRejectedValue(new ContentRequestError(403, ''));
    expect(await progressAfter()).toBe(false);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('maybe when no answer came, the server failed or the id is in use', async () => {
    for (const err of [new TypeError('Failed to fetch'), new ContentRequestError(500, ''), new ContentRequestError(409, '', true)]) {
      saved.mockReset().mockRejectedValue(err);
      expect(await progressAfter()).toBe(true);
    }
  });

  it('yes when only a secret passage was refused', async () => {
    saved.mockResolvedValueOnce({ id: ENTRY }).mockRejectedValueOnce(new ContentRequestError(403, ''));
    expect(await progressAfter()).toBe(true);
    expect(saved).toHaveBeenCalledTimes(2);
  });
});
