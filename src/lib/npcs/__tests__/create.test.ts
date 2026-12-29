/** A new NPC (phase 3): what a commoner brings along, and what happens to the picture and the values when a step fails */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createNpc: vi.fn(), uploadPortrait: vi.fn(), deletePortrait: vi.fn(), readyCombat: vi.fn(), store: vi.fn() }));
vi.mock('../client', async (load) => ({ ...(await load<typeof import('../client')>()), createNpc: mocks.createNpc }));
vi.mock('../giveStore', () => ({ readyCombat: mocks.readyCombat }));
vi.mock('../../characters/client', async (load) => ({ ...(await load<typeof import('../../characters/client')>()), uploadPortrait: mocks.uploadPortrait, deletePortrait: mocks.deletePortrait }));

import type { CampaignKeys } from '../../campaign/keys';
import { CharacterApiError } from '../../characters/client';
import type { Identity } from '../../crypto/identity';
import type { CharacterBuild } from '../../rules/srd521/types';
import { createNpcFrom, type NpcTemplate } from '../create';

const keys = {} as CampaignKeys;
const identity = {} as Identity;
const portrait = { path: 'campaigns/a.webp' };
const template: NpcTemplate = { id: 'c', name: 'Mara', role: 'Wirtin', appearance: ' Rote Schürze ', combat: { kind: 'build', build: { level: 3 } as CharacterBuild } };
const create = (more: Partial<Parameters<typeof createNpcFrom>[0]> = {}) => createNpcFrom({ name: ' Mara ', role: ' Wirtin ', picture: null, template: null, ...more }, 'campaign', keys, identity);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.createNpc.mockResolvedValue({ id: 'id', publicId: 'pub' });
  mocks.uploadPortrait.mockResolvedValue(portrait);
  mocks.readyCombat.mockResolvedValue(mocks.store);
});

describe('createNpcFrom', () => {
  it('needs only a name and starts hidden, without a picture or values', async () => {
    await expect(create()).resolves.toEqual({ publicId: 'pub', values: true });
    const [, , , card, story, revealed] = mocks.createNpc.mock.calls[0];
    expect(card).toMatchObject({ name: 'Mara', classLabel: 'Wirtin', portrait: null, level: 1 });
    expect(Object.values(story.fields).every((text) => text === '')).toBe(true);
    expect(revealed).toBe(false);
    expect(mocks.uploadPortrait).not.toHaveBeenCalled();
    expect(mocks.store).not.toHaveBeenCalled();
  });

  it('brings the picture, and the appearance, level and values of a commoner', async () => {
    await expect(create({ picture: new Blob(['x']), template })).resolves.toEqual({ publicId: 'pub', values: true });
    const [, , , card, story] = mocks.createNpc.mock.calls[0];
    expect(card).toMatchObject({ portrait, level: 3 });
    expect(story.fields.appearance).toBe('Rote Schürze');
    expect(mocks.store).toHaveBeenCalledWith('campaign', 'id', keys, identity);
  });

  it('says that the values are missing instead of failing: the NPC exists', async () => {
    mocks.store.mockRejectedValue(new Error('offline'));
    await expect(create({ template })).resolves.toEqual({ publicId: 'pub', values: false });
  });

  it('creates nothing when the values cannot be made ready', async () => {
    mocks.readyCombat.mockRejectedValue(new Error('gone'));
    await expect(create({ picture: new Blob(['x']), template })).rejects.toThrow('gone');
    expect(mocks.uploadPortrait).not.toHaveBeenCalled();
    expect(mocks.createNpc).not.toHaveBeenCalled();
  });

  it('removes the picture only when the server refused the NPC', async () => {
    mocks.createNpc.mockRejectedValueOnce(new CharacterApiError(403, 'no'));
    await expect(create({ picture: new Blob(['x']) })).rejects.toThrow();
    expect(mocks.deletePortrait).toHaveBeenCalledWith(portrait.path);
    mocks.deletePortrait.mockClear();
    mocks.createNpc.mockRejectedValueOnce(new TypeError('network'));
    await expect(create({ picture: new Blob(['x']) })).rejects.toThrow();
    expect(mocks.deletePortrait).not.toHaveBeenCalled();
  });
});
