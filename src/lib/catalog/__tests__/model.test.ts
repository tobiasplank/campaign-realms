import { describe, expect, it } from 'vitest';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import { openCatalogIndex, sealCatalogIndex } from '../../crypto/catalogIndex';
import type { SrdIndexEntry } from '../../campaignContent/resolve';
import {
  addCollection,
  canonicalJson,
  contentHash,
  emptyCatalogIndex,
  groupCatalog,
  parseCatalogIndex,
  referenceKind,
  referenceName,
  removeCollection,
  renameCollection,
  setInCollection,
  type CatalogEntry,
} from '../model';

const CAMPAIGN_A = '0193a1b2-0000-7000-8000-00000000a001';
const CAMPAIGN_B = '0193a1b2-0000-7000-8000-00000000a002';
const USER = '0193a1b2-0000-7000-8000-00000000f001';
const COLLECTION = '0193a1b2-0000-7000-8000-00000000c001';

const entry = (id: string, campaignId: string, lineageId: string, hash: string, patch: Partial<CatalogEntry> = {}): CatalogEntry => ({
  contentId: `0193a1b2-0000-7000-8000-${id.padStart(12, '0')}`,
  campaignId,
  kind: 'species',
  lineageId,
  name: { de: 'Küstenvolk' },
  revision: 1,
  keyVersion: 1,
  hash: hash.repeat(64),
  readonly: false,
  ...patch,
});

const srd: SrdIndexEntry[] = [{ kind: 'species', slug: 'human', name: { en: 'Human' }, facts: {} }];

describe('contentHash', () => {
  it('ignores key order, the format version and the lineage', async () => {
    const a = await contentHash({ v: 1, lineageId: 'x', name: { de: 'A', en: 'B' }, data: { speed: 30, size: 'medium' } });
    const b = await contentHash({ data: { size: 'medium', speed: 30 }, name: { en: 'B', de: 'A' }, lineageId: 'y', v: 2 });
    const c = await contentHash({ name: { de: 'A', en: 'B' }, data: { speed: 35, size: 'medium' } });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(canonicalJson({ b: [1, { d: 1, c: 2 }], a: undefined })).toBe('{"b":[1,{"c":2,"d":1}]}');
  });

  it('counts campaign references by the lineage they point to', async () => {
    const original = '0193a1b2-0000-7000-8000-0000000000d1';
    const copy = '0193a1b2-0000-7000-8000-0000000000d2';
    const lineages = new Map([
      [original, 'lineage-class'],
      [copy, 'lineage-class'],
    ]);
    const a = await contentHash({ data: { class: `campaign:${original}@4` } }, lineages);
    const b = await contentHash({ data: { class: `campaign:${copy}@1` } }, lineages);
    expect(a).toBe(b);
    expect(await contentHash({ data: { class: `campaign:${copy}@1` } })).not.toBe(a);
  });
});

describe('groupCatalog', () => {
  it('groups copies by lineage and SRD variants under their original', () => {
    const lineage = '0193a1b2-0000-7000-8000-0000000000f1';
    const groups = groupCatalog(srd, [
      entry('1', CAMPAIGN_A, lineage, 'a'),
      entry('2', CAMPAIGN_B, lineage, 'a'),
      entry('3', CAMPAIGN_A, 'srd:species:human', 'b', { name: { de: 'Mensch der Küste' } }),
    ]);
    const own = groups.find((group) => group.lineageId === lineage);
    expect(own?.members).toHaveLength(2);
    expect(own?.srd).toBeNull();
    expect(own?.differs).toBe(false);
    const variant = groups.find((group) => group.lineageId === 'srd:species:human');
    expect(variant?.srd?.slug).toBe('human');
    expect(variant?.differs).toBe(true);
  });

  it('marks a lineage whose copies differ', () => {
    const lineage = '0193a1b2-0000-7000-8000-0000000000f2';
    const [group] = groupCatalog([], [entry('1', CAMPAIGN_A, lineage, 'a'), entry('2', CAMPAIGN_B, lineage, 'c')]);
    expect(group.differs).toBe(true);
  });
});

describe('collections', () => {
  it('adds, renames, fills and removes collections', () => {
    let index = addCollection(emptyCatalogIndex(), COLLECTION, '  Küstenabenteuer ');
    expect(index.collections).toEqual([{ id: COLLECTION, name: 'Küstenabenteuer', lineages: [] }]);
    expect(addCollection(index, COLLECTION, '   ')).toBe(index);
    index = renameCollection(index, COLLECTION, 'Riff');
    index = setInCollection(index, COLLECTION, 'srd:species:human', true);
    index = setInCollection(index, COLLECTION, 'srd:species:human', true);
    expect(index.collections[0]).toEqual({ id: COLLECTION, name: 'Riff', lineages: ['srd:species:human'] });
    expect(setInCollection(index, COLLECTION, 'srd:species:human', false).collections[0].lineages).toEqual([]);
    expect(removeCollection(index, COLLECTION).collections).toEqual([]);
  });
});

describe('parseCatalogIndex', () => {
  it('keeps valid parts and rejects other versions', () => {
    const valid = entry('1', CAMPAIGN_A, 'srd:species:human', 'a');
    const parsed = parseCatalogIndex({
      v: 1,
      entries: [valid, { ...valid, contentId: 'not-a-uuid' }, { ...valid, kind: 'ruleset' }],
      collections: [{ id: COLLECTION, name: 'Riff', lineages: ['x', 'x', 3] }, { id: COLLECTION, name: '  ', lineages: [] }],
    });
    expect(parsed?.entries).toEqual([valid]);
    expect(parsed?.collections).toEqual([{ id: COLLECTION, name: 'Riff', lineages: ['x'] }]);
    expect(parseCatalogIndex({ v: 2, entries: [], collections: [] })).toBeNull();
  });
});

describe('sealed catalog index', () => {
  const owner = generateHybridKeypair();
  const index = { ...emptyCatalogIndex(), entries: [entry('1', CAMPAIGN_A, 'srd:species:human', 'a')] };

  it('round-trips and is bound to user and revision', async () => {
    const sealed = await sealCatalogIndex(index, USER, 3, serializePublicKeys(owner));
    expect(await openCatalogIndex(sealed, USER, serializePrivateKeys(owner))).toEqual(index);
    await expect(openCatalogIndex({ ...sealed, revision: 4 }, USER, serializePrivateKeys(owner))).rejects.toThrow();
    await expect(openCatalogIndex(sealed, CAMPAIGN_A, serializePrivateKeys(owner))).rejects.toThrow();
    await expect(openCatalogIndex(sealed, USER, serializePrivateKeys(generateHybridKeypair()))).rejects.toThrow();
  });
});

describe('referenceName', () => {
  const feats: SrdIndexEntry[] = [...srd, { kind: 'feat', slug: 'alert', name: { en: 'Alert', de: 'Aufmerksam' }, facts: {} }];
  const own = entry('7', CAMPAIGN_A, '0193a1b2-0000-7000-8000-0000000000f7', 'a', { kind: 'feat', name: { en: 'Sea Legs' } });

  it('names SRD refs, bare slugs in kind fields and known campaign content', () => {
    expect(referenceKind(['data', 'feat', 'feat'])).toBe('feat');
    expect(referenceKind(['data', 'spells'])).toBe('spell');
    expect(referenceKind(['data', 'speed'])).toBeNull();
    expect(referenceName('alert', 'feat', feats, [], 'de')).toBe('Aufmerksam');
    expect(referenceName('srd:species:human', null, feats, [], 'en')).toBe('Human');
    expect(referenceName(`campaign:${own.contentId}@3`, 'feat', feats, [own], 'en')).toBe('Sea Legs');
    expect(referenceName(`campaign:${CAMPAIGN_B}@1`, 'feat', feats, [own], 'en')).toBeNull();
    expect(referenceName('alert', null, feats, [], 'en')).toBeUndefined();
    expect(referenceName('30 ft.', 'feat', feats, [], 'en')).toBeUndefined();
  });
});
