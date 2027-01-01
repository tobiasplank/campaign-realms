import { describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../campaign/keys';
import type { Identity } from '../../../crypto/identity';
import { saveCampaignContent } from '../../../campaignContent/client';
import type { TravelMeans } from '../means';
import { draftOf, isSame, knownBefore, milesOf, NEW_MEANS, takenIn, type SharedMeans } from '../meansDraft';
import { saveMeans } from '../meansStore';

vi.mock('../../../campaignContent/client', async (original) => ({ ...(await original<object>()), saveCampaignContent: vi.fn() }));

const griffon: TravelMeans = { v: 1, name: 'Griffon', way: 'air', speed: 8, hours: 8 };
const open: SharedMeans = { means: griffon, shared: true };

describe('a form while another DM stores the same means of travel', () => {
  it('never shares again what the other one took back', () => {
    const typed = { ...draftOf(open, 'en'), name: 'Old griffon' };
    expect(takenIn(typed, open, { ...open, shared: false }, 'en')).toEqual({ ...typed, shared: false });
  });

  it('takes in every value it did not change itself', () => {
    const typed = { ...draftOf(open, 'en'), hours: 6 };
    const next = takenIn(typed, open, { means: { ...griffon, name: 'Hippogriff', speed: 10, hours: 4 }, shared: true }, 'en');
    expect(next).toMatchObject({ name: 'Hippogriff', speed: 10, hours: 6, shared: true });
  });

  it('keeps that it was shared here while the other one changed something else', () => {
    const hidden = { ...open, shared: false };
    expect(takenIn({ ...draftOf(hidden, 'de'), shared: true }, hidden, { means: { ...griffon, hours: 5 }, shared: false }, 'de')).toMatchObject({ shared: true, hours: 5 });
  });

  it('sees that sharing was taken back although the answer to sharing it got lost', () => {
    const at = (revision: number, shared: boolean) => ({ means: griffon, shared, handle: { revision } });
    const [before, sent, newest] = [at(1, false), { means: griffon, shared: true }, at(3, false)];
    const known = knownBefore(before, newest, sent);
    expect(isSame(newest, known)).toBe(false);
    expect(takenIn(draftOf(sent, 'en'), known, newest, 'en').shared).toBe(false);
    // The own state is the newest, or never arrived
    expect(knownBefore(before, at(2, true), sent)).toBe(sent);
    expect(knownBefore(before, at(2, false), sent)).toBe(before);
  });

  it('knows its own values again', () => {
    expect(isSame(open, { means: { ...griffon }, shared: true })).toBe(true);
    expect(isSame(open, { ...open, shared: false })).toBe(false);
    expect(isSame(open, { ...open, means: { ...griffon, way: 'land', slowed: true } })).toBe(false);
  });

  it('leaves a speed as it was stored until someone types another', () => {
    const odd = { means: { ...griffon, speed: 8.123456 }, shared: false };
    expect(milesOf(draftOf(odd, 'de'), odd, 'de')).toBe(8.123456);
    expect(milesOf({ ...NEW_MEANS, speed: 5 }, null, 'en')).toBe(5);
    expect(milesOf(NEW_MEANS, null, 'en')).toBeNull();
  });
});

it('stores new means under the id of their form, so a second try is the same row', async () => {
  const save = vi.mocked(saveCampaignContent).mockResolvedValue({ id: 'n', campaignId: 'c', kind: 'travel_means', visibility: 'gm', key: new Uint8Array(), keyVersion: 1, revision: 1 });
  const nobody = {} as unknown as CampaignKeys & Identity;
  await saveMeans('c', griffon, false, null, 'n', nobody, nobody);
  await saveMeans('c', griffon, false, null, 'n', nobody, nobody);
  expect(save.mock.calls.map(([, input]) => input.id)).toEqual(['n', 'n']);
});
