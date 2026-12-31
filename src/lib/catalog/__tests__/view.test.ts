/** Tabs, filters and versions side by side of "Your content" (redesign) */
import { describe, expect, it } from 'vitest';
import type { CatalogGroup } from '../model';
import { activeFilters, chooseVersion, filterGroups, kindsOn, NO_FILTERS, onTab, tabOf } from '../view';

const group = (lineageId: string, kind: CatalogGroup['kind'], name: Record<string, string>, more: Partial<CatalogGroup> & { campaigns?: string[] } = {}): CatalogGroup => ({
  lineageId,
  kind,
  srd: more.srd ?? null,
  differs: more.differs ?? false,
  members: (more.campaigns ?? ['a']).map((campaignId, at) => ({ contentId: `${lineageId}-${at}`, campaignId, kind: kind === 'monster' ? 'creature' : kind, lineageId, name: { en: '', ...name }, revision: 1, keyVersion: 1, hash: '', readonly: false })),
});
const net = group('net', 'spell', { en: 'Kelp Net', de: 'Netz aus Seetang' }, { campaigns: ['a', 'b'], differs: true });
const light = group('light', 'spell', { de: 'Licht' }, { srd: { kind: 'spell', slug: 'light', name: { en: 'Light' }, facts: {} } });
const feat = group('feat', 'feat', { de: 'Späher' });
const groups = [net, light, feat];
const ids = (found: CatalogGroup[]) => found.map((one) => one.lineageId);

describe('filterGroups', () => {
  it('sorts every kind into one of the tabs', () => {
    expect(['class', 'language', 'spell', 'item', 'monster', 'commoner', 'note'].map((kind) => tabOf(kind as CatalogGroup['kind']))).toEqual(['character', 'character', 'spell', 'item', 'creature', 'creature', 'note']);
    expect(ids(filterGroups(groups, 'character', '', NO_FILTERS, []))).toEqual(['feat']);
  });

  it('finds names in every language, also the one of the SRD original, without accents', () => {
    expect(ids(filterGroups(groups, 'all', 'kelp', NO_FILTERS, []))).toEqual(['net']);
    expect(ids(filterGroups(groups, 'all', ' LIGHT ', NO_FILTERS, []))).toEqual(['light']);
    expect(ids(filterGroups(groups, 'all', 'spaher', NO_FILTERS, []))).toEqual(['feat']);
  });

  it('narrows by campaign, origin, language, collection and differences', () => {
    const found = (filters: Partial<typeof NO_FILTERS>) => ids(filterGroups(groups, 'all', '', { ...NO_FILTERS, ...filters }, [{ id: 'mine', name: 'Mine', lineages: ['feat'] }]));
    expect(found({ kind: 'spell' })).toEqual(['net', 'light']);
    expect(found({ campaign: 'b' })).toEqual(['net']);
    expect(found({ source: 'srd' })).toEqual(['light']);
    expect(found({ source: 'own' })).toEqual(['net', 'feat']);
    expect(found({ language: 'en' })).toEqual(['net']);
    expect(found({ collection: 'mine' })).toEqual(['feat']);
    expect(found({ differsOnly: true })).toEqual(['net']);
    // A collection deleted meanwhile filters nothing
    expect(found({ collection: 'gone' })).toHaveLength(3);
  });

  it('offers the exact kinds of a tab and lets go of one that stands on another', () => {
    const more = [...groups, group('elf', 'species', { en: 'Elf' }), group('rule', 'note', { en: 'Fog' })];
    expect(kindsOn(more, 'character').sort()).toEqual(['feat', 'species']);
    expect(kindsOn(more, 'all')).toHaveLength(4);
    expect(kindsOn(more, 'item')).toEqual([]);
    const feats = { ...NO_FILTERS, kind: 'feat' as const, campaign: 'b' };
    expect(onTab(feats, 'character')).toBe(feats);
    expect(onTab(feats, 'all')).toBe(feats);
    expect(onTab(feats, 'spell')).toEqual({ ...NO_FILTERS, campaign: 'b' });
  });

  it('counts the filters in force', () => {
    expect(activeFilters(NO_FILTERS)).toBe(0);
    expect(activeFilters({ ...NO_FILTERS, campaign: 'b', differsOnly: true })).toBe(2);
  });
});

describe('chooseVersion', () => {
  it('adds and removes; one too many replaces the one chosen longest ago', () => {
    expect(chooseVersion(['srd', 'a'], 'b', 2)).toEqual(['a', 'b']);
    expect(chooseVersion(['srd', 'a'], 'b', 3)).toEqual(['srd', 'a', 'b']);
    expect(chooseVersion(['srd', 'a'], 'srd', 2)).toEqual(['a']);
  });
});
