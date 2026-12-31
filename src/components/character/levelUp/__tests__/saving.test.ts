/** A level up that stops halfway is finished by the next try, never stored twice */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SectionHandle, SectionValues } from '../../../../lib/characters/client';
import type { Identity } from '../../../../lib/crypto/identity';
import { fighterBuild } from '../../../../lib/rules/srd521/__tests__/fixtures';
import { levelUpSaving } from '../saving';

const client = vi.hoisted(() => ({ createCheckpoint: vi.fn(), saveSection: vi.fn(), saveSectionWithLog: vi.fn() }));
vi.mock('../../../../lib/characters/client', () => client);

const identity = {} as Identity;
const handle = (revision: number): SectionHandle => ({ key: new Uint8Array(1), keyVersion: 1, revision });
const sheet = (level: number, notes = ''): SectionValues['sheet'] => ({ version: 1, build: { ...fighterBuild(), level }, notes });
const card = (level: number): SectionValues['card'] => ({ version: 1, name: 'Ada', portrait: null, classLabel: `Fighter ${level}`, speciesLabel: 'Human', level });
const opened = () => ({ sheet: { value: sheet(1), handle: handle(4) }, card: { value: card(1), handle: handle(2) } });
const log = vi.fn(() => Promise.resolve());

beforeEach(() => {
  vi.resetAllMocks();
  client.createCheckpoint.mockResolvedValue('c1');
  client.saveSectionWithLog.mockImplementation((_id: string, _section: string, _value: unknown, from: SectionHandle) => Promise.resolve({ handle: handle(from.revision + 1), logId: 'l1' }));
  client.saveSection.mockImplementation((_id: string, _section: string, _value: unknown, from: SectionHandle) => Promise.resolve(handle(from.revision + 1)));
});

describe('levelUpSaving', () => {
  it('stores checkpoint, sheet and card once', async () => {
    await levelUpSaving('x', opened(), identity)({ sheet: sheet(2), card: card(2) }, log);
    expect(client.createCheckpoint).toHaveBeenCalledTimes(1);
    expect(client.saveSectionWithLog).toHaveBeenCalledTimes(1);
    expect(client.saveSection).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith({ logId: 'l1', before: sheet(1), after: sheet(2) });
  });

  it('goes on with the card when only the card failed', async () => {
    const save = levelUpSaving('x', opened(), identity);
    client.saveSection.mockRejectedValueOnce(new Error('offline'));
    await expect(save({ sheet: sheet(2), card: card(2) }, log)).rejects.toThrow('offline');
    await save({ sheet: sheet(2), card: card(2) }, log);
    expect(client.createCheckpoint).toHaveBeenCalledTimes(1);
    expect(client.saveSectionWithLog).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(client.saveSection).toHaveBeenCalledTimes(2);
  });

  it('stores a sheet changed after the failure as its next revision', async () => {
    const save = levelUpSaving('x', opened(), identity);
    client.saveSection.mockRejectedValueOnce(new Error('offline'));
    await expect(save({ sheet: sheet(2), card: card(2) }, log)).rejects.toThrow();
    await save({ sheet: sheet(3), card: card(3) }, log);
    expect(client.createCheckpoint).toHaveBeenCalledTimes(1);
    expect(client.saveSectionWithLog.mock.calls.map(([, , , from]) => from.revision)).toEqual([4, 5]);
    expect(log).toHaveBeenLastCalledWith({ logId: 'l1', before: sheet(2), after: sheet(3) });
  });

  it('stores nothing without the checkpoint, and the sheet again when the sheet failed', async () => {
    const save = levelUpSaving('x', opened(), identity);
    client.createCheckpoint.mockRejectedValueOnce(new Error('full'));
    await expect(save({ sheet: sheet(2), card: card(2) }, log)).rejects.toThrow('full');
    expect(client.saveSectionWithLog).not.toHaveBeenCalled();
    client.saveSectionWithLog.mockRejectedValueOnce(new Error('offline'));
    await expect(save({ sheet: sheet(2), card: card(2) }, log)).rejects.toThrow('offline');
    expect(client.saveSection).not.toHaveBeenCalled();
    await save({ sheet: sheet(2), card: card(2) }, log);
    expect(client.createCheckpoint).toHaveBeenCalledTimes(2);
    expect(client.saveSection).toHaveBeenCalledTimes(1);
  });
});
