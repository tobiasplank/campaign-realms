import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServiceClient } from '../media';
import { removeWaitingFiles } from '../removals';

interface Waiting {
  bucket_id: string;
  object_path: string;
}

/** A storage and its list; `fails` says which packets the storage service refuses */
function storage(waiting: Waiting[], fails: (paths: string[]) => boolean = () => false) {
  const state = { waiting, removed: [] as string[], packets: [] as number[], rounds: 0, listFails: false, finishFails: false };
  const service = {
    rpc: (name: string, args: { p_limit: number; p_bucket_id: string; p_object_paths: string[] }) => {
      if (name === 'media_to_remove') {
        state.rounds += 1;
        return Promise.resolve(state.listFails ? { data: null, error: { code: 'XX000' } } : { data: state.waiting.slice(0, args.p_limit), error: null });
      }
      if (state.finishFails) return Promise.resolve({ data: null, error: { code: 'XX000' } });
      state.waiting = state.waiting.filter((row) => row.bucket_id !== args.p_bucket_id || !args.p_object_paths.includes(row.object_path));
      return Promise.resolve({ data: null, error: null });
    },
    storage: {
      from: () => ({
        remove: (paths: string[]) => {
          state.packets.push(paths.length);
          if (fails(paths)) return Promise.resolve({ data: null, error: { name: 'StorageApiError' } });
          state.removed.push(...paths);
          return Promise.resolve({ data: [], error: null });
        },
      }),
    },
  };
  return { state, service: service as unknown as ServiceClient };
}

const files = (count: number, bucket = 'campaign-maps'): Waiting[] => Array.from({ length: count }, (_, index) => ({ bucket_id: bucket, object_path: `${bucket}/${index}.bin` }));

describe('removeWaitingFiles', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('deletes everything on the list in packets, also beyond the first thousand', async () => {
    const { state, service } = storage([...files(2150), ...files(30, 'campaign-assets-secure')]);
    expect(await removeWaitingFiles(service)).toBe(true);
    expect(state.waiting).toEqual([]);
    expect(state.removed).toHaveLength(2180);
    expect(Math.max(...state.packets)).toBe(100);
  });

  it('keeps a refused packet on the list, goes on with the others and deletes it the next time', async () => {
    let broken = true;
    const { state, service } = storage(files(250), (paths) => broken && paths.includes('campaign-maps/120.bin'));
    expect(await removeWaitingFiles(service)).toBe(false);
    expect(state.waiting).toHaveLength(100);
    expect(state.rounds).toBe(1);
    broken = false;
    expect(await removeWaitingFiles(service)).toBe(true);
    expect(state.waiting).toEqual([]);
  });

  it('deletes nothing when the list cannot be read', async () => {
    const { state, service } = storage(files(3));
    state.listFails = true;
    expect(await removeWaitingFiles(service)).toBe(false);
    expect(state.packets).toEqual([]);
    expect(state.waiting).toHaveLength(3);
  });

  it('ends when files are gone but the list cannot be written', async () => {
    const { state, service } = storage(files(1000));
    state.finishFails = true;
    expect(await removeWaitingFiles(service)).toBe(false);
    expect(state.rounds).toBe(1);
  });
});
