/** The card follows only the sheet that counts, once, and never against another window */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Identity } from '../../crypto/identity';
import { fighterBuild } from '../../rules/srd521/__tests__/fixtures';
import { followedCard, followSheet, mayFollow, type CardToFollow } from '../cardFollow';
import { CharacterApiError, type SectionHandle, type SectionValues } from '../client';

const calls = vi.hoisted(() => ({ fetchCharacterHead: vi.fn(), saveSection: vi.fn(), fetchProposal: vi.fn() }));
vi.mock('../client', async (original) => ({ ...(await original<object>()), fetchCharacterHead: calls.fetchCharacterHead, saveSection: calls.saveSection }));
vi.mock('../proposals', () => ({ fetchProposal: calls.fetchProposal }));

const identity = {} as Identity;
const handle = (revision: number): SectionHandle => ({ key: new Uint8Array(1), keyVersion: 1, revision });
const card: SectionValues['card'] = { version: 1, name: 'Ada', portrait: null, classLabel: 'Fighter', speciesLabel: 'Human', level: 3 };
const behind = (patch: Partial<CardToFollow> = {}): CardToFollow => ({
  record: { id: 'x', keyVersion: 1, campaignId: null },
  card: { value: card, handle: handle(2) },
  sheet: { build: { ...fighterBuild(), level: 5 }, handle: handle(7) },
  classes: [{ level: 4 }, { level: 1 }],
  classLabel: 'Fighter 4 / Wizard 1',
  ...patch,
});
const head = (patch: object = {}) => ({ keyVersion: 1, campaignId: null, rekeyRequired: false, card: 2, sheet: 7, story: 1, ...patch });
const inCampaign = () => behind({ record: { id: 'x', keyVersion: 1, campaignId: 'c' } });

beforeEach(() => {
  vi.resetAllMocks();
  calls.fetchCharacterHead.mockResolvedValue(head());
  calls.fetchProposal.mockResolvedValue({ proposal: null });
  calls.saveSection.mockResolvedValue(handle(3));
});

describe('followedCard', () => {
  it('takes level and classes of the sheet and leaves the rest', () => {
    expect(followedCard(behind())).toEqual({ ...card, level: 5, classLabel: 'Fighter 4 / Wizard 1' });
  });

  it('has nothing to do for a card that fits, whatever language its text is in', () => {
    expect(followedCard(behind({ card: { value: { ...card, level: 5, classLabel: 'Kämpfer' }, handle: handle(2) } }))).toBeNull();
  });

  it('names no classes it does not know', () => {
    expect(followedCard(behind({ classes: [{ level: 4 }] }))).toBeNull();
  });
});

describe('mayFollow', () => {
  it('leaves drafts, handed over characters, old keys and waiting edits alone', () => {
    const record = { status: 'complete', rekeyRequired: false } as const;
    expect(mayFollow(record)).toBe(true);
    for (const patch of [{ status: 'draft' as const }, { rekeyRequired: true }, { handoverFrom: { id: 'u', name: 'Bo' } }, { editWaits: true as const }]) expect(mayFollow({ ...record, ...patch } as Parameters<typeof mayFollow>[0])).toBe(false);
  });
});

describe('followSheet', () => {
  it('stores the card and nothing else', async () => {
    expect(await followSheet(behind(), identity)).toBe(true);
    expect(calls.saveSection.mock.calls).toEqual([['x', 'card', { ...card, level: 5, classLabel: 'Fighter 4 / Wizard 1' }, handle(2), identity]]);
    expect(calls.fetchProposal).not.toHaveBeenCalled();
  });

  it('waits while a proposal of the DM is open', async () => {
    calls.fetchCharacterHead.mockResolvedValue(head({ campaignId: 'c' }));
    calls.fetchProposal.mockResolvedValueOnce({ proposal: { status: 'sent' } });
    expect(await followSheet(inCampaign(), identity)).toBe(false);
    expect(calls.saveSection).not.toHaveBeenCalled();
    calls.fetchProposal.mockResolvedValueOnce({ proposal: { status: 'answered' } });
    expect(await followSheet(inCampaign(), identity)).toBe(true);
  });

  it('stores nothing over what changed since the page was opened', async () => {
    for (const now of [null, head({ card: 3 }), head({ sheet: 8 }), head({ keyVersion: 2 }), head({ campaignId: 'c' }), head({ rekeyRequired: true }), head({ npc: true })]) {
      calls.fetchCharacterHead.mockResolvedValueOnce(now);
      expect(await followSheet(behind(), identity)).toBe(false);
    }
    expect(calls.saveSection).not.toHaveBeenCalled();
  });

  it('stores one card for two open windows, and the second one stays quiet', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    // As the server does it: only the next revision is taken
    let stored = 2;
    calls.saveSection.mockImplementation(async (_id: string, _section: string, _value: unknown, from: SectionHandle) => {
      if (from.revision !== stored) throw new CharacterApiError(409, 'conflict');
      stored = from.revision + 1;
      return handle(stored);
    });
    expect((await Promise.all([followSheet(behind(), identity), followSheet(behind(), identity)])).sort()).toEqual([false, true]);
    expect(stored).toBe(3);
    expect(quiet).not.toHaveBeenCalled();
    quiet.mockRestore();
  });

  it('gives up without a word on the page when something fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    calls.saveSection.mockRejectedValueOnce(new CharacterApiError(500, 'failed'));
    expect(await followSheet(behind(), identity)).toBe(false);
    calls.fetchCharacterHead.mockRejectedValueOnce(new Error('offline'));
    expect(await followSheet(behind(), identity)).toBe(false);
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
});
