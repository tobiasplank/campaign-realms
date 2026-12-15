import { describe, expect, it } from 'vitest';
import { validateContentData } from '../../srd/schema';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { fighterBuild, ref, srd } from '../../rules/srd521/__tests__/fixtures';
import { DEFAULT_REPAIR, STANDARD_STAGES } from '../conditions';
import { repairOptions } from '../care';
import { MATERIAL_PACK, chooseMaterial, gradeFor, materialData, materialPayload, missingMaterials, piecesFor, type HeldMaterial } from '../materials';
import { materialTexts } from '../materialTexts';
import { changeAllowed, type InventoryChange } from '../../campaign/inventory';
import { defaultCurrencyBook } from '../../campaign/currency';

const item = (slug: string) => srd.get('item', ref('item', slug))!;
const steel = (held: number): HeldMaterial => ({ ref: 'campaign:steel', held, repairs: { material: 'metal', grade: 'fine', points: 25 } });
const iron = (held: number): HeldMaterial => ({ ref: 'campaign:iron', condition: 'good', held, repairs: { material: 'metal', grade: 'plain', points: 10 } });

describe('repair material package', () => {
  it('holds every material in every grade with valid item data and texts', async () => {
    expect(MATERIAL_PACK).toHaveLength(15);
    const texts = await materialTexts();
    for (const definition of MATERIAL_PACK) {
      expect(validateContentData('item', materialData(definition))).toEqual([]);
      const payload = materialPayload(definition, texts);
      expect(payload.name.en).toBeTruthy();
      expect(payload.name.de).toBeTruthy();
    }
    expect(missingMaterials([{ data: materialData(MATERIAL_PACK[0]) }])).toHaveLength(14);
  });

  it('needs finer material for rarer items', () => {
    expect(gradeFor(item('longsword').data)).toBe('plain');
    expect(gradeFor({ ...item('longsword').data, magic: { rarity: 'rare', attunement: false } })).toBe('fine');
    expect(gradeFor({ ...item('longsword').data, magic: { rarity: 'legendary', attunement: false } })).toBe('masterwork');
  });

  it('uses whole pieces, at least one, and the lowest grade that suffices', () => {
    expect(piecesFor(1, 10)).toBe(1);
    expect(piecesFor(30, 10)).toBe(3);
    expect(piecesFor(31, 10)).toBe(4);
    expect(chooseMaterial([steel(5), iron(3)], 'metal', 'plain', 30)).toMatchObject({ ref: 'campaign:iron', count: 3, condition: 'good' });
    // Too little iron: steel mends more per piece
    expect(chooseMaterial([steel(5), iron(2)], 'metal', 'plain', 30)).toMatchObject({ ref: 'campaign:steel', count: 2 });
    expect(chooseMaterial([iron(9)], 'metal', 'fine', 30)).toEqual({ missing: true, material: 'metal', grade: 'fine', count: 2 });
  });
});

describe('the material rule in repairs', () => {
  const base = deriveCharacterSheet(fighterBuild(), srd);
  const sheet = { ...base, carried: [...base.equipment.items, { item: ref('item', 'smiths-tools'), quantity: 1 }] };
  const input = {
    ref: ref('item', 'chain-mail'),
    data: item('chain-mail').data,
    stages: STANDARD_STAGES,
    rules: { ...DEFAULT_REPAIR, materials: true },
    sheet,
    toolAbility: (tool: string) => srd.get('item', tool)?.data.tool?.ability ?? null,
    tried: () => false,
    lineKey: 'k',
    perStage: 60,
  };

  it('asks for material instead of coins, more for more durability', () => {
    // Worn to good: 60 uses back, 6 pieces of iron
    expect(repairOptions({ ...input, condition: 'worn', materials: [iron(10)] })[0]).toMatchObject({ cost: 0, material: { ref: 'campaign:iron', count: 6 } });
    // Small nicks: 2 uses still take a whole piece
    expect(repairOptions({ ...input, condition: 'good', wear: 2, materials: [iron(10)] })[0]).toMatchObject({ touchUp: true, material: { count: 1 } });
    expect(repairOptions({ ...input, condition: 'worn', materials: [] })[0].material).toMatchObject({ missing: true, count: 6 });
  });

  it('lets owners use up material in a condition entry, never gain it', () => {
    const book = defaultCurrencyBook();
    const entry = (items: { ref: string; quantity: number; condition: string }[]) =>
      ({ v: 2, id: '01a25000-0000-7000-8000-000000000009', characterId: '01a24f67-bae7-77a8-bb61-c224b3b185b8', coins: {}, items, reason: '', kind: 'condition' }) satisfies InventoryChange;
    const mail = ref('item', 'chain-mail');
    expect(changeAllowed(entry([{ ref: mail, quantity: -1, condition: 'worn' }, { ref: mail, quantity: 1, condition: 'good' }, { ref: 'campaign:iron', quantity: -6, condition: 'good' }]), 'owner', book)).toBe(true);
    expect(changeAllowed(entry([{ ref: mail, quantity: -1, condition: 'worn' }, { ref: mail, quantity: 1, condition: 'good' }, { ref: 'campaign:iron', quantity: 6, condition: 'good' }]), 'owner', book)).toBe(false);
  });
});
