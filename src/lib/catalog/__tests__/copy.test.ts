import { describe, expect, it } from 'vitest';
import { catalogSuggestions } from '../copy';
import type { CatalogEntry } from '../model';

const LINEAGE = '0193a1b2-0000-7000-8000-0000000000a1';
const OTHER = '0193a1b2-0000-7000-8000-0000000000a2';
const SOURCE = '0193a1b2-0000-7000-8000-00000000c001';
const PLAYER_ONLY = '0193a1b2-0000-7000-8000-00000000c002';

const entry = (contentId: string, patch: Partial<CatalogEntry>): CatalogEntry => ({
  contentId,
  campaignId: SOURCE,
  kind: 'species',
  lineageId: OTHER,
  name: { en: 'Tritonfolk' },
  revision: 1,
  keyVersion: 1,
  hash: '',
  readonly: false,
  ...patch,
});

const text = (value: Record<string, string>) => value.en ?? '';
const references = { [LINEAGE]: { kind: 'species' as const, name: { en: 'Tritonfolk' } } };
const campaigns = new Map([[SOURCE, 'Coast']]);

describe('catalog suggestions', () => {
  it('lists the same lineage first, then the same kind and name', () => {
    const entries = [
      entry('0193a1b2-0000-7000-8000-0000000000e1', {}),
      entry('0193a1b2-0000-7000-8000-0000000000e2', { lineageId: LINEAGE, name: { en: 'Renamed' } }),
      entry('0193a1b2-0000-7000-8000-0000000000e3', { kind: 'feat' }),
      entry('0193a1b2-0000-7000-8000-0000000000e4', { campaignId: PLAYER_ONLY }),
      entry('0193a1b2-0000-7000-8000-0000000000e5', { readonly: true }),
      entry('0193a1b2-0000-7000-8000-0000000000e6', { name: { en: 'Elf' } }),
    ];
    const found = catalogSuggestions(`former:${LINEAGE}`, references, entries, campaigns, text);
    expect(found.map((item) => [item.entry.contentId.slice(-2), item.same])).toEqual([
      ['e2', true],
      ['e1', false],
    ]);
  });

  it('finds nothing for other references', () => {
    expect(catalogSuggestions('srd:species:elf', references, [entry('0193a1b2-0000-7000-8000-0000000000e1', {})], campaigns, text)).toEqual([]);
  });
});
