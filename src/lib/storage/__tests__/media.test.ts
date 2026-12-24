/** Uploading a file (plan section 8.5): the bookkeeping has to follow, or the file goes again */
import { describe, expect, it, vi } from 'vitest';
import { uploadMedia, type ServiceClient } from '../media';

const upload = { userId: 'u', bucket: 'campaign-maps' as const, path: 'u/f.bin', body: new Uint8Array(3), contentType: 'application/octet-stream', campaignId: 'c', contentId: 'm' };

function server(failing: string | null) {
  const calls: string[] = [];
  const answer = (name: string) => {
    calls.push(name);
    return Promise.resolve({ data: null, error: name === failing ? { code: 'XX000', message: 'no' } : null });
  };
  const service = { rpc: (name: string) => answer(name), storage: { from: () => ({ upload: () => answer('upload'), remove: () => answer('remove') }) } };
  return { calls, service: service as unknown as ServiceClient };
}

describe('uploadMedia', () => {
  it('reserves, uploads and confirms', async () => {
    const { calls, service } = server(null);
    expect(await uploadMedia(service, upload)).toEqual({ ok: true });
    expect(calls).toEqual(['reserve_media', 'upload', 'confirm_media']);
  });

  it('is no success when the entry could not be confirmed, and takes the file back', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { calls, service } = server('confirm_media');
    expect(await uploadMedia(service, upload)).toMatchObject({ ok: false, reason: 'failed' });
    expect(calls).toEqual(['reserve_media', 'upload', 'confirm_media', 'remove', 'release_media']);
  });
});
