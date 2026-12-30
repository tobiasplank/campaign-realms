/** Requests name the version of the page and notice the refusal (plan 01, section 6) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_HEADER } from '../../versions/client';
import { isPageOutdated, OUTDATED_EVENT } from '../../versions/outdated';
import { SIGN_IN_NEEDED_EVENT } from '../../crypto/sessionEnd';
import { apiFetch } from '../request';

afterEach(() => vi.unstubAllGlobals());

describe('apiFetch', () => {
  it('asks for a new sign-in when a write is refused, and only then', async () => {
    const page = new EventTarget();
    const heard = vi.fn();
    page.addEventListener(SIGN_IN_NEEDED_EVENT, heard);
    vi.stubGlobal('window', page);
    vi.stubGlobal('document', { documentElement: { dataset: { account: 'someone' } } });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response('{}', { status: Number(url.split('/').at(-1)) })));
    await apiFetch('/api/x/401');
    await apiFetch('/api/x/403', { method: 'POST' });
    await apiFetch('/api/auth/login/401', { method: 'POST' });
    expect(heard).not.toHaveBeenCalled();
    await apiFetch('/api/x/401', { method: 'POST' });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('adds the version and keeps the given headers', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', send);
    await apiFetch('/api/x', { method: 'POST', headers: { Accept: 'application/json' }, body: '{}' });
    const init = send.mock.calls[0]?.[1];
    const headers = new Headers(init?.headers);
    expect([init?.method, headers.get('Accept'), headers.get(CLIENT_HEADER)]).toEqual(['POST', 'application/json', '0.0.0+test']);
  });

  it('announces an outdated page once, and only for that refusal', async () => {
    const page = new EventTarget();
    const heard = vi.fn();
    page.addEventListener(OUTDATED_EVENT, heard);
    vi.stubGlobal('window', page);
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response('{}', { status: Number(url.slice(5)) })));
    await apiFetch('/api/409');
    expect(isPageOutdated()).toBe(false);
    expect((await apiFetch('/api/412')).status).toBe(412);
    await apiFetch('/api/412');
    expect(isPageOutdated()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
