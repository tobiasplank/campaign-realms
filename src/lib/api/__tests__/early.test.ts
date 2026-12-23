/** Answers the page's head asked for are handed out once and never after a write or a change */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '../request';
import { sharedChanged } from '../shared';

const send = vi.fn<typeof fetch>();
const page: { realmEarly?: Record<string, { askedAt: number; answer: Promise<Response | null> }> } = {};
const early = (answer: Response | null, askedAt = Date.now()) => {
  page.realmEarly = { '/api/keys': { askedAt, answer: Promise.resolve(answer) } };
};

beforeEach(() => {
  send.mockReset().mockImplementation(async () => new Response('"asked"'));
  vi.stubGlobal('fetch', send);
  vi.stubGlobal('window', page);
});
afterEach(() => vi.unstubAllGlobals());

const read = async () => (await apiFetch('/api/keys')).json();

describe('early answers', () => {
  it('hands the waiting answer to the first caller only', async () => {
    early(new Response('"early"'));
    expect(await Promise.all([read(), read()])).toEqual(['early', 'asked']);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('asks again when the early request failed or was refused', async () => {
    early(null);
    expect(await read()).toBe('asked');
    early(new Response('{}', { status: 500 }));
    expect(await read()).toBe('asked');
  });

  it('keeps the answer when the page only notes a visit', async () => {
    early(new Response('"early"'));
    await apiFetch('/api/campaigns/01a2a2ff-5cb5-76a3-a614-b624439ec839/dashboard', { method: 'POST' });
    expect(await read()).toBe('early');
  });

  it('never uses an answer after a write, a change signal or a minute', async () => {
    early(new Response('"early"'));
    await apiFetch('/api/other', { method: 'POST' });
    expect(await read()).toBe('asked');
    early(new Response('"early"'));
    sharedChanged({ table: 'campaign_members', op: 'INSERT', campaign: null });
    expect(await read()).toBe('asked');
    early(new Response('"early"'), Date.now() - 61_000);
    expect(await read()).toBe('asked');
  });
});
