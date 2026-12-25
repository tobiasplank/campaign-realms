/** The kinds of monsters load once and as a whole: a second request would come with the capture ([SEC-1]) */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const answer = vi.fn<() => Promise<Response>>();
vi.mock('../../ui/whenIdle', () => ({ whenIdle: (run: () => void) => run() }));
vi.mock('../../api/request', () => ({ apiFetch: answer }));

beforeEach(() => {
  vi.resetModules();
  answer.mockReset();
});

describe('loadCreatureKinds', () => {
  it('names the kind of every monster from one list', async () => {
    answer.mockResolvedValue(Response.json({ success: true, monsters: [{ slug: 'guard', name: { en: 'Guard' }, creatureType: 'humanoid' }, { slug: 'wolf', creatureType: 'beast' }] }));
    const { loadCreatureKinds } = await import('../creatureKinds');
    expect([...(await loadCreatureKinds())]).toEqual([['guard', 'humanoid'], ['wolf', 'beast']]);
    await loadCreatureKinds();
    expect(answer).toHaveBeenCalledTimes(1);
    expect(answer).toHaveBeenCalledWith('/api/srd/monsters', expect.anything());
  });

  it('does not ask again after a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    answer.mockRejectedValue(new Error('offline'));
    const { loadCreatureKinds } = await import('../creatureKinds');
    expect((await loadCreatureKinds()).size).toBe(0);
    expect((await loadCreatureKinds()).size).toBe(0);
    expect(answer).toHaveBeenCalledTimes(1);
  });
});
