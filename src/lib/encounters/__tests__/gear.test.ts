import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gearItems, srdItemSlugs } from '../gear';
import { factsOf } from '../opponents';

// Only the slugs: on a German page the items carry no English names
const items = srdItemSlugs(JSON.parse(readFileSync('src/data/srd/5.2.1/items.json', 'utf8')) as { slug: string }[]);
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
    expect(gearItems('Scimitar, Shield (0)', items)).toEqual({ lines: [{ ref: 'srd:item:scimitar', quantity: 1 }], unmatched: [] });
    expect(gearItems('Dragon scale, Rope', items)).toEqual({ lines: [{ ref: 'srd:item:rope', quantity: 1 }], unmatched: ['Dragon scale'] });
  });

  it('gives the guard its shirt, shield and spear from its stat block', () => {
    const guard = monsters.find((monster) => monster.slug === 'guard')!;
    expect(factsOf(guard.data as Parameters<typeof factsOf>[0], items).gear.map((line) => line.ref)).toEqual(['srd:item:chain-shirt', 'srd:item:shield', 'srd:item:spear']);
    expect(gearItems('Holy Symbol, Thieves’ Tools', items).lines.map((line) => line.ref)).toEqual(['srd:item:amulet', 'srd:item:thieves-tools']);
    expect(gearItems('Shield', srdItemSlugs([{ slug: 'spear' }, {}]))).toEqual({ lines: [], unmatched: ['Shield'] });
  });

  it('finds an item for every gear word of the SRD monsters', () => {
    const withGear = monsters.filter((monster) => monster.data.details?.gear?.en);
    expect(withGear.length).toBeGreaterThan(40);
    const unmatched = withGear.flatMap((monster) => gearItems(monster.data.details!.gear!.en, items).unmatched.map((word) => `${monster.slug}: ${word}`));
    expect(unmatched).toEqual([]);
  });
});
