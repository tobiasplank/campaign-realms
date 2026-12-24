/** Pictures platform admins gave SRD items reach the pages beside the sources, as those of spells do (rulesFiles.ts) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import items from '../../../data/srd/5.2.1/items.json';
import { createRulesContent, type RulesContent } from '../../rules/srd521/content';
import type { createSupabaseServerClient } from '../../supabase';
import { srdRef } from '../content';
import { entryImage } from '../entryImage';
import { readRulesSources } from '../rulesFiles';
import { rulesFile } from '../rulesFilesServer';

// Only what admins gave; the default pictures have their own test
vi.mock('../../../data/srd-pictures/pictures.json', () => ({ default: {} }));

afterEach(() => vi.unstubAllGlobals());

const rows = items.map(({ slug, name, description, data }) => ({ id: slug, ruleset: 'srd-5.2.1', slug, name, description, data, category: null }));
const image = { path: 'item/longsword/01a2a8db-3345-7635-9c8a-c057f77b77e5.webp', width: 1024, height: 1024, crops: { avatar: { x: 0, y: 0, width: 0.5, height: 0.5 } }, credit: 'Someone, CC0' };
const pictured = { kind: 'item', slug: 'longsword', name: null, description: null, data: null, image, revision: 1, updated_at: '2026-12-24T10:00:00Z' };

let overrides: unknown[] = [];

function query(table: string) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    range: () => chain,
    then: (resolve: (answer: { data: unknown[]; error: null }) => unknown) => Promise.resolve({ data: table === 'items' ? rows : table === 'srd_overrides' ? overrides : [], error: null }).then(resolve),
  };
  return chain;
}
const supabase = { from: query } as unknown as ReturnType<typeof createSupabaseServerClient>;

async function read(body: string, version: string): Promise<RulesContent> {
  vi.stubGlobal('fetch', async () => new Response(body));
  return createRulesContent(await readRulesSources([`/api/srd/rules/items?lang=en&v=${version}`]));
}

describe('pictures of items', () => {
  it.each(['de', 'en'] as const)('reach the page beside the sources (%s)', async (locale) => {
    overrides = [];
    const before = await rulesFile(supabase, 'items', locale);
    expect(JSON.parse(before.body)).not.toHaveProperty('itemImages');
    overrides = [pictured];
    const after = await rulesFile(supabase, 'items', locale);
    expect(after.version).not.toBe(before.version);
    // Pages from before the field read the sources strictly
    expect(JSON.stringify((JSON.parse(after.body) as { sources: unknown }).sources)).not.toContain('"image"');
    const content = await read(after.body, after.version);
    expect(entryImage(content.get('item', srdRef('item', 'longsword')))).toEqual(image);
    expect(entryImage(content.get('item', srdRef('item', 'shield')))).toBeNull();
  });

  it('never land on a spell of the same slug, nor the other way round', async () => {
    const source = (kind: string) => ({ kind, slug: 'light', name: { en: 'Light' }, data: {} });
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ success: true, sources: [source('item'), source('spell')], itemImages: { light: image } })));
    const [item, spell] = await readRulesSources(['/api/srd/rules/items?lang=en&v=same-slug']);
    expect(entryImage(item)).toEqual(image);
    expect(entryImage(spell)).toBeNull();
  });

  it('are left out when their shape is unknown, never the item', async () => {
    const body = JSON.stringify({ success: true, sources: [{ kind: 'item', slug: 'longsword', name: { en: 'Longsword' }, data: items.find(({ slug }) => slug === 'longsword')?.data }], itemImages: { longsword: { path: 'https://example.test/x.webp', width: 1, height: 1 } } });
    const item = (await read(body, 'broken')).get('item', srdRef('item', 'longsword'));
    expect(item?.name.en).toBe('Longsword');
    expect(entryImage(item)).toBeNull();
  });
});
