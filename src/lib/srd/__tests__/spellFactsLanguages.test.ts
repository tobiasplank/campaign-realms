/**
 * SRD spells roll the same in every language: what a German page derives
 * from the rules files equals what an English page reads from the text.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { createSupabaseServerClient } from '../../supabase';
import spells from '../../../data/srd/5.2.1/spells.json';
import { castingOrder, compareSpells, rangeOrder } from '../../../components/character/sheet/spellFilters';
import { spellAction } from '../../encounters/spellActions';
import type { CastingStats } from '../../play/spellbook';
import { createRulesContent, type RulesContent } from '../../rules/srd521/content';
import { spellFacts } from '../../rules/srd521/spellFacts';
import { parseWire } from '../../api/wire';
import { srdRef } from '../content';
import { entryImage } from '../entryImage';
import { readRulesSources } from '../rulesFiles';
import { rulesFile } from '../rulesFilesServer';
import { entryTextFacts, spellFactsWire } from '../spellFactsWire';

// Only what admins gave; the default pictures have their own test
vi.mock('../../../data/srd-pictures/pictures.json', () => ({ default: {} }));

afterEach(() => vi.unstubAllGlobals());

const rows = spells.map((spell) => ({ id: spell.slug, ruleset: 'srd-5.2.1', slug: spell.slug, name: spell.name, description: spell.description, data: spell.data }));

let overrides: unknown[] = [];

function query(table: string) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    range: () => chain,
    then: (resolve: (answer: { data: unknown[]; error: null }) => unknown) => Promise.resolve({ data: table === 'spells' ? rows : table === 'srd_overrides' ? overrides : [], error: null }).then(resolve),
  };
  return chain;
}
const supabase = { from: query } as unknown as ReturnType<typeof createSupabaseServerClient>;

async function pageContent(locale: 'de' | 'en'): Promise<RulesContent> {
  const file = await rulesFile(supabase, 'options', locale);
  vi.stubGlobal('fetch', async () => new Response(file.body));
  return createRulesContent(await readRulesSources([`/api/srd/rules/options?lang=${locale}&v=${file.version}`]));
}

const stats: CastingStats = { key: 'class', kind: 'class', ref: 'srd:class:wizard', modifier: 3, attackBonus: 6, saveDc: 14 };

function actionOf(content: RulesContent, slug: string, castLevel: number, characterLevel: number) {
  const spell = content.get('spell', srdRef('spell', slug));
  if (!spell) throw new Error(slug);
  const text = spell.description.en ?? spell.description.de;
  return spellAction(text, spell.data.level, castLevel, characterLevel, stats, 3, slug, spell.data.concentration === true, spell.data.facts, entryTextFacts(spell));
}

describe('SRD spells on German pages', () => {
  it('have the rolls, damage and saves of the English ones, with German texts', async () => {
    const [german, english] = [await pageContent('de'), await pageContent('en')];
    expect(english.list('spell')).toHaveLength(spells.length);
    for (const { slug, data } of spells) {
      const de = german.get('spell', srdRef('spell', slug));
      const en = english.get('spell', srdRef('spell', slug));
      expect(Object.keys(de?.description ?? {}), slug).toEqual(['de']);
      expect(en?.textFacts, slug).toBeUndefined();
      const { half: _half, ...facts } = spellFacts(de?.description.de, de?.data.facts, entryTextFacts(de));
      expect(facts, slug).toEqual(spellFacts(en?.description.en, en?.data.facts));
      for (const [castLevel, characterLevel] of [[data.level, 1], [Math.max(data.level, 9), 20]]) {
        expect(actionOf(german, slug, castLevel, characterLevel), slug).toEqual(actionOf(english, slug, castLevel, characterLevel));
      }
    }
    expect(actionOf(german, 'fireball', 3, 5)).toMatchObject({ damage: '8d6', save: { ability: 'dex', dc: 14, half: true } });
    expect(actionOf(german, 'sacred-flame', 0, 5)).toMatchObject({ damage: '2d8', save: { ability: 'dex', half: false } });
  });
});

describe('sorting spells on German pages', () => {
  it.each(spells.map(({ slug, data }) => [slug, data] as const))('orders %s like on English ones', (_slug, { castingTime, range }) => {
    expect(castingOrder(castingTime.de)).toBe(castingOrder(castingTime.en));
    expect(rangeOrder(range.de)).toBe(rangeOrder(range.en));
  });

  it('sorts by casting time and range with German texts alone', async () => {
    const german = await pageContent('de');
    const refs = ['wish', 'misty-step', 'shield', 'fire-bolt', 'alarm'].map((slug) => srdRef('spell', slug));
    const sorted = (sort: 'castingTime' | 'range') => [...refs].sort((a, b) => compareSpells(a, b, sort, german, (ref) => ref, 'de')).map((ref) => ref.split(':')[2]);
    expect(sorted('castingTime')).toEqual(['misty-step', 'shield', 'fire-bolt', 'wish', 'alarm']);
    expect(sorted('range')).toEqual(['misty-step', 'shield', 'wish', 'alarm', 'fire-bolt']);
  });
});

describe('spellFacts', () => {
  const read = spellFacts('A 20-foot-radius Sphere. A Dexterity saving throw, taking 8d6 Fire damage.');

  it('keeps stored facts ahead of what the server read', () => {
    expect(spellFacts('Ein Text', { damage: [{ dice: '2d4', type: 'cold' }] }, read)).toEqual({ damage: [{ dice: '2d4', type: 'cold' }], conditions: [], area: { shape: 'sphere', size: 20 } });
  });

  it('reads campaign spells from their own text as before', () => {
    expect(spellFacts('Ein Text ohne Zahlen')).toEqual({ damage: [], conditions: [] });
  });
});

describe('spellFactsWire', () => {
  const base = { damage: [{ dice: '8d6', type: 'fire' }], conditions: [] };

  it('accepts the shapes the server sends', () => {
    expect(parseWire(spellFactsWire, base)).toEqual(base);
    expect(parseWire(spellFactsWire, { ...base, upcast: { kind: 'dice', dice: '1d6', target: 'damage' } })).not.toBeNull();
  });

  it.each([
    { ...base, price: 1 },
    { ...base, damage: [{ dice: 'many', type: 'fire' }] },
    { ...base, conditions: ['sleepy'] },
    { ...base, upcast: { kind: 'magic' } },
    { ...base, upcast: { kind: 'toString' } },
    { ...base, upcast: { kind: 'text', amount: 1 } },
    { ...base, cantrip: { kind: 'dice', steps: ['2d8', '3d8'] } },
    { conditions: [] },
  ])('refuses anything else (%#)', (value) => {
    expect(parseWire(spellFactsWire, value)).toBeNull();
  });
});

describe('pictures of spells', () => {
  const image = { path: 'spell/fireball/01a2a8db-3345-7635-9c8a-c057f77b77e5.webp', width: 1024, height: 1024, crops: { avatar: { x: 0, y: 0, width: 0.5, height: 0.5 } }, credit: 'Someone, CC0' };
  const pictured = { kind: 'spell', slug: 'fireball', name: null, description: null, data: null, image, revision: 1, updated_at: '2026-12-24T10:00:00Z' };

  it.each(['de', 'en'] as const)('reach the page beside the sources (%s)', async (locale) => {
    const before = JSON.parse((await rulesFile(supabase, 'options', locale)).body) as Record<string, unknown>;
    expect(before).not.toHaveProperty('spellImages');
    overrides = [pictured];
    const content = await pageContent(locale);
    overrides = [];
    expect(entryImage(content.get('spell', srdRef('spell', 'fireball')))).toEqual(image);
    expect(entryImage(content.get('spell', srdRef('spell', 'light')))).toBeNull();
    // Pages from before the field read the sources strictly
    expect(JSON.stringify(before.sources)).not.toContain('"image"');
  });

  it('come with those of feats, subclasses and languages, each by kind and slug', async () => {
    const own = { path: 'language/dwarvish/01a2a8db-3345-7635-9c8a-c057f77b77e5.webp', width: 160, height: 160 };
    const name = { en: 'Dwarvish' };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ success: true, sources: [{ kind: 'language', slug: 'dwarvish', name, data: {} }, { kind: 'feat', slug: 'dwarvish', name, data: {} }], optionImages: { language: { dwarvish: own } } })));
    const sources = await readRulesSources(['/api/srd/rules/options?lang=en&v=options']);
    expect(sources.map(({ image }) => image)).toEqual([own, undefined]);
  });

  it('are left out when their shape is unknown, never the rules data', async () => {
    const source = { kind: 'spell', slug: 'fireball', name: { en: 'Fireball' }, data: spells.find((spell) => spell.slug === 'fireball')?.data };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ success: true, sources: [source], spellImages: { fireball: { path: 'https://example.test/x.webp', width: 1, height: 1 } } })));
    const spell = createRulesContent(await readRulesSources(['/api/srd/rules/options?lang=en&v=broken'])).get('spell', srdRef('spell', 'fireball'));
    expect(spell?.name.en).toBe('Fireball');
    expect(entryImage(spell)).toBeNull();
  });
});
