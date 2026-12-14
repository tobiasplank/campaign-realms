import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gearItems } from '../gear';

const items = (JSON.parse(readFileSync('src/data/srd/5.2.1/items.json', 'utf8')) as { slug: string; name: { en: string } }[]).map((item) => ({ slug: item.slug, name: item.name.en }));
const monsters = JSON.parse(readFileSync('src/data/srd/5.2.1/monsters.json', 'utf8')) as { slug: string; data: { details?: { gear?: { en: string } } } }[];

describe('stat block gear', () => {
  it('reads names, counts and plurals', () => {
    expect(gearItems('Leather Armor, Scimitar, Shield, Shortbow', items).lines).toEqual([
      { ref: 'srd:item:leather-armor', quantity: 1 },
      { ref: 'srd:item:scimitar', quantity: 1 },
      { ref: 'srd:item:shield', quantity: 1 },
      { ref: 'srd:item:shortbow', quantity: 1 },
    ]);
    expect(gearItems('Javelins (6)', items).lines).toEqual([{ ref: 'srd:item:javelin', quantity: 6 }]);
    expect(gearItems('Dragon scale, Rope', items)).toEqual({ lines: [{ ref: 'srd:item:rope', quantity: 1 }], unmatched: ['Dragon scale'] });
  });

  it('finds an item for every gear word of the SRD monsters', () => {
    const withGear = monsters.filter((monster) => monster.data.details?.gear?.en);
    expect(withGear.length).toBeGreaterThan(40);
    const unmatched = withGear.flatMap((monster) => gearItems(monster.data.details!.gear!.en, items).unmatched.map((word) => `${monster.slug}: ${word}`));
    expect(unmatched).toEqual([]);
  });
});
