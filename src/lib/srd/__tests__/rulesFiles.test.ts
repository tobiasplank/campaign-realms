/** Rules files are read once per page and address, in the shape the server writes */
import { afterEach, expect, it, vi } from 'vitest';
import { readRulesSources, readSrdNames } from '../rulesFiles';

afterEach(() => vi.unstubAllGlobals());

const answer = (body: unknown) => async () => new Response(JSON.stringify(body));

it('reads each address once and puts the parts together', async () => {
  const send = vi.fn<typeof fetch>().mockImplementation(async (url) => {
    const kind = String(url).includes('items') ? 'item' : 'class';
    return new Response(JSON.stringify({ success: true, sources: [{ kind, slug: kind, name: { en: kind }, data: {} }] }));
  });
  vi.stubGlobal('fetch', send);
  const files = ['/api/srd/rules/options?lang=en&v=a', '/api/srd/rules/items?lang=en&v=a'];
  const [first] = await Promise.all([readRulesSources(files), readRulesSources(files)]);
  expect(first.map((source) => source.kind)).toEqual(['class', 'item']);
  expect(send).toHaveBeenCalledTimes(2);
});

it('refuses unknown shapes and asks again after a failure', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const file = ['/api/srd/rules/names?lang=en&v=b'];
  vi.stubGlobal('fetch', vi.fn(answer({ success: true, entries: [{ kind: 'item', slug: 'rope', name: { en: 'Rope' }, facts: {}, price: 1 }] })));
  await expect(readSrdNames(file)).rejects.toThrow();
  vi.stubGlobal('fetch', vi.fn(answer({ success: true, entries: [{ kind: 'item', slug: 'rope', name: { en: 'Rope' }, facts: {} }] })));
  expect(await readSrdNames(file)).toHaveLength(1);
});
