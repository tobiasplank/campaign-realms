/* Body readers of the API routes (audit fix plan WP-11) */
import { describe, expect, it } from 'vitest';
import { readJsonBody, readJsonObject, readTextFields } from '../http';

describe('readJsonBody', () => {
  const request = (body: string, headers: Record<string, string> = {}) => new Request('http://x', { method: 'PUT', body, headers });

  it('parses bodies within the limit', async () => {
    expect(await readJsonBody(request('{"a":1}'), 100)).toEqual({ ok: true, value: { a: 1 } });
  });

  it('rejects bodies above the limit, declared or actual', async () => {
    expect(await readJsonBody(request('{}', { 'content-length': '5000' }), 100)).toEqual({ ok: false, status: 413 });
    expect(await readJsonBody(request(`"${'x'.repeat(200)}"`), 100)).toEqual({ ok: false, status: 413 });
  });

  it('rejects invalid JSON', async () => {
    expect(await readJsonBody(request('{'), 100)).toEqual({ ok: false, status: 400 });
  });
});

describe('readJsonObject', () => {
  const request = (body: string) => new Request('http://x', { method: 'POST', body });

  it('answers the object when it holds only listed keys', async () => {
    expect(await readJsonObject(request('{"id":"a","note":"b"}'), ['id', 'note', 'status'])).toEqual({ ok: true, value: { id: 'a', note: 'b' } });
  });

  it('answers 400 for unknown keys, arrays, scalars and invalid JSON', async () => {
    for (const body of ['{"id":"a","isAdmin":true}', '[]', '"text"', 'null', '{']) {
      expect(await readJsonObject(request(body), ['id'])).toEqual({ ok: false, status: 400 });
    }
  });

  it('keeps the size limit of readJsonBody', async () => {
    expect(await readJsonObject(request(`{"id":"${'x'.repeat(200)}"}`), ['id'], 100)).toEqual({ ok: false, status: 413 });
  });
});

describe('readTextFields', () => {
  const jsonRequest = (body: unknown) =>
    new Request('http://x', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

  it('reads named text fields from JSON and forms, missing ones as empty', async () => {
    expect(await readTextFields(jsonRequest({ code: '123456', redirect: null }), ['code', 'redirect'])).toEqual({ code: '123456', redirect: '' });
    const form = new URLSearchParams({ identifier: 'a', password: 'b' });
    const request = new Request('http://x', { method: 'POST', body: form, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect(await readTextFields(request, ['identifier', 'password', 'redirect'])).toEqual({ identifier: 'a', password: 'b', redirect: '' });
  });

  it('rejects unknown keys, non-text values, long texts and other content types', async () => {
    expect(await readTextFields(jsonRequest({ code: '1', extra: '2' }), ['code'])).toBeNull();
    expect(await readTextFields(jsonRequest({ code: 123456 }), ['code'])).toBeNull();
    expect(await readTextFields(jsonRequest({ code: 'x'.repeat(65) }), ['code'], 64)).toBeNull();
    expect(await readTextFields(jsonRequest(['code']), ['code'])).toBeNull();
    expect(await readTextFields(new Request('http://x', { method: 'POST', body: '{}' }), ['code'])).toBeNull();
  });
});
