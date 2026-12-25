/** The rules files are built once per version, follow admin changes and are never kept incomplete */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { createSupabaseServerClient } from '../../supabase';

type Answer = { data: unknown[] | null; error: { code: string } | null };

const tables: Record<string, Answer> = {};
const asked: string[] = [];

/** Every filter returns the query itself, which answers with the table's rows */
function query(table: string) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    range: () => chain,
    then: (resolve: (answer: Answer) => unknown) => {
      asked.push(table);
      return Promise.resolve(tables[table] ?? { data: [], error: null }).then(resolve);
    },
  };
  return chain;
}
const supabase = { from: query } as unknown as ReturnType<typeof createSupabaseServerClient>;

const item = (name: string) => ({ id: 'i', ruleset: 'srd-5.2.1', slug: 'rope', name: { en: name, de: 'Seil' }, description: { en: 'A rope' }, data: {}, category: 'gear' });

beforeEach(() => {
  vi.resetModules();
  for (const table of Object.keys(tables)) delete tables[table];
  asked.length = 0;
  tables.items = { data: [item('Rope')], error: null };
});

const load = () => import('../rulesFilesServer');

describe('rules files', () => {
  it('builds a part once and names it by its content', async () => {
    const { rulesFile, rulesFileAddresses } = await load();
    const [address] = await rulesFileAddresses(supabase, 'de', ['items']);
    const file = await rulesFile(supabase, 'items', 'de');
    expect(address).toBe(`/api/srd/rules/items?lang=de&v=${file.version}`);
    expect(JSON.parse(file.body)).toMatchObject({ success: true, sources: [{ kind: 'item', slug: 'rope', name: { de: 'Seil' } }] });
    expect(asked.filter((table) => table === 'items')).toHaveLength(1);
    expect((await rulesFile(supabase, 'items', 'en')).version).not.toBe(file.version);
  });

  it('builds again after an admin change', async () => {
    const { rulesFile } = await load();
    const before = await rulesFile(supabase, 'items', 'en');
    tables.srd_overrides = { data: [{ kind: 'item', slug: 'rope', name: null, description: { en: 'A better rope' }, data: null, image: null, revision: 2, updated_at: '2026-12-23T10:00:00Z' }], error: null };
    const after = await rulesFile(supabase, 'items', 'en');
    expect(after.version).not.toBe(before.version);
    expect(after.body).toContain('A better rope');
  });

  it('never keeps a part with a table that could not be read', async () => {
    const { rulesFile } = await load();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    tables.items = { data: null, error: { code: '57014' } };
    expect((await rulesFile(supabase, 'items', 'en')).complete).toBe(false);
    tables.items = { data: [item('Rope')], error: null };
    const file = await rulesFile(supabase, 'items', 'en');
    expect(file.body).toContain('Rope');
    expect(file.complete).toBe(true);
  });

  it.each(['items', 'options', 'names', 'monsters'])('answers %s with an error nobody keeps while a table or the admin changes can not be read', async (part) => {
    vi.doMock('../../supabase', () => ({ createSupabaseServerClient: () => ({ ...supabase, auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) } }) }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { GET } = await import('../../../pages/api/srd/rules/[part]');
    const { rulesFile } = await load();
    const ask = async () => {
      // The very address the broken file would have had
      const version = await rulesFile(supabase, part as 'items', 'en').then((file) => file.version, () => 'x'.repeat(16));
      const url = new URL(`https://app.test/api/srd/rules/${part}?lang=en&v=${version}`);
      return GET({ params: { part }, url, locals: { locale: 'en' } } as unknown as Parameters<typeof GET>[0]) as Promise<Response>;
    };
    for (const table of [{ items: 'items', options: 'feats', names: 'monsters', monsters: 'monsters' }[part]!, 'srd_overrides']) {
      const before = tables[table];
      tables[table] = { data: null, error: { code: '57014' } };
      const refused = await ask();
      expect([refused.status, refused.headers.get('Cache-Control')]).toEqual([500, 'no-store']);
      tables[table] = before ?? { data: [], error: null };
    }
    const answer = await ask();
    expect([answer.status, answer.headers.get('Cache-Control')]).toEqual([200, 'private, max-age=31536000, immutable']);
    vi.doUnmock('../../supabase');
  });

  it('names the stat blocks by their content, admin changes included', async () => {
    const { rulesFile, monstersAddress } = await load();
    tables.monsters = { data: [{ id: 'm', ruleset: 'srd-5.2.1', slug: 'wolf', name: { en: 'Wolf', de: 'Wolf', fr: 'Loup' }, description: { en: '' }, data: { armorClass: 12, typeLine: { en: 'Beast', de: 'Tier', fr: 'Bête' } } }], error: null };
    const before = await monstersAddress(supabase, 'de');
    expect(JSON.parse((await rulesFile(supabase, 'monsters', 'de')).body)).toMatchObject({ monsters: [{ kind: 'monster', slug: 'wolf', data: { armorClass: 12, typeLine: { en: 'Beast', de: 'Tier' } } }] });
    expect((await rulesFile(supabase, 'monsters', 'de')).body).not.toContain('Bête');
    tables.srd_overrides = { data: [{ kind: 'monster', slug: 'wolf', name: null, description: null, data: { armorClass: 15 }, image: null, revision: 2, updated_at: '2026-12-23T10:00:00Z' }], error: null };
    const after = await monstersAddress(supabase, 'de');
    expect(after).toMatch(/^\/api\/srd\/rules\/monsters\?lang=de&v=/);
    expect(after).not.toBe(before);
    expect(JSON.parse((await rulesFile(supabase, 'monsters', 'de')).body)).toMatchObject({ monsters: [{ slug: 'wolf', modified: true, data: { armorClass: 15 } }] });
  });

  it('sends no stat blocks at all when a table could not be read', async () => {
    const { rulesFile, monstersAddress } = await load();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    tables.monsters = { data: null, error: { code: '57014' } };
    await expect(rulesFile(supabase, 'monsters', 'en')).rejects.toThrow();
    expect(await monstersAddress(supabase, 'en')).toBeNull();
    tables.monsters = { data: [], error: null };
    tables.srd_overrides = { data: null, error: { code: '57014' } };
    await expect(rulesFile(supabase, 'monsters', 'en')).rejects.toThrow();
  });
});
