import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startForCertain } from '../start';
import { RestChanged, type StoredRestWithCharacters } from '../wire';

const rest = (id: string, revision = 3): StoredRestWithCharacters => ({ id, createdBy: null, revision, terms: 1, plan: { keyVersion: 1, iv: '', ciphertext: '' }, startedAt: '2026-12-30T12:00:00Z', characters: [] });
const begun = { open: null, last: rest('a') };
const open = { open: rest('a'), last: rest('before') };
const lost = new Error('Failed to fetch');

function steps(sends: (Error | null)[], answers: (typeof begun | typeof open | Error)[]) {
  const send = vi.fn(async () => {
    const next = sends.shift();
    if (next) throw next;
  });
  const ask = vi.fn(async () => {
    const next = answers.shift();
    if (!next || next instanceof Error) throw next ?? new Error('not expected');
    return next;
  });
  return { id: 'a', revision: 3, send, ask, onSilence: vi.fn(), wait: vi.fn(async () => undefined) };
}

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));

describe('starting a rest for certain', () => {
  it('asks nothing when the answer arrives', async () => {
    const all = steps([null], []);
    await startForCertain(all);
    expect(all.ask).not.toHaveBeenCalled();
  });

  it('goes on when the rest has begun although the answer got lost', async () => {
    const all = steps([lost], [begun]);
    await startForCertain(all);
    expect(all.send).toHaveBeenCalledTimes(1);
  });

  it('waits until the server answers again and says so once', async () => {
    const all = steps([lost], [lost, lost, begun]);
    await startForCertain(all);
    expect(all.onSilence).toHaveBeenCalledTimes(1);
    expect(all.wait).toHaveBeenCalledTimes(2);
  });

  it('starts once more when the first try never arrived', async () => {
    const all = steps([lost, null], [open]);
    await startForCertain(all);
    expect(all.send).toHaveBeenCalledTimes(2);
  });

  it('takes the first try that arrived late for its own', async () => {
    await expect(startForCertain(steps([lost, new RestChanged()], [open, begun]))).resolves.toBeUndefined();
  });

  it('leaves the clock to the DM role who was faster', async () => {
    const all = steps([new RestChanged()], []);
    await expect(startForCertain(all)).rejects.toBeInstanceOf(RestChanged);
    await expect(startForCertain(steps([lost, new RestChanged()], [{ open: null, last: rest('a', 4) }, { open: null, last: rest('a', 4) }]))).rejects.toBeInstanceOf(RestChanged);
  });

  it('fails when the server refuses twice', async () => {
    await expect(startForCertain(steps([lost, lost], [open, open]))).rejects.toBe(lost);
  });
});
