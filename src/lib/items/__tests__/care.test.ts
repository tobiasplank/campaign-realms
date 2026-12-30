import type { CharacterSheet } from '../../rules/srd521/types';
import { cantripRepairSpells, knownSpellRefs, lineDurability, MENDING, MENDING_POWER, repairPowerOf, spellBlocked, spellTarget, type RepairSpell } from '../care';
import { NICK_DC, toolOutcome } from '../../rules/srd521/repair';
import { describe, expect, it } from 'vitest';
import { STANDARD_STAGES, DEFAULT_REPAIR, betterStage, defaultConditionSettings, parseConditionSettings, worseStage } from '../conditions';
import { repairOptions, stageShift } from '../care';
import { durabilityOf } from '../../rules/srd521/durability';
import { materialOf, repairDc } from '../../rules/srd521/repair';
import { changeAllowed, type InventoryChange } from '../../campaign/inventory';
import { defaultCurrencyBook } from '../../campaign/currency';
import { addRepair, addWear, emptyPlayState, longRest, parsePlayState, shortRest, wearKey, playLimits } from '../../play/state';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { fighterBuild, ref, srd } from '../../rules/srd521/__tests__/fixtures';

const book = defaultCurrencyBook();
const item = (slug: string) => srd.get('item', ref('item', slug))!;
const change = (patch: Pick<Partial<InventoryChange>, 'coins' | 'items'>): InventoryChange => ({ v: 2, id: '01a25000-0000-7000-8000-000000000009', characterId: '01a24f67-bae7-77a8-bb61-c224b3b185b8', coins: {}, items: [], reason: '', kind: 'condition', ...patch });

describe('durability', () => {
  it('follows the category table', () => {
    expect(durabilityOf(ref('item', 'dagger'), item('dagger').data)).toBe(30);
    expect(durabilityOf(ref('item', 'longsword'), item('longsword').data)).toBe(50);
    expect(durabilityOf(ref('item', 'longbow'), item('longbow').data)).toBe(40);
    expect(durabilityOf(ref('item', 'chain-mail'), item('chain-mail').data)).toBe(60);
    expect(durabilityOf(ref('item', 'leather-armor'), item('leather-armor').data)).toBe(25);
    expect(durabilityOf(ref('item', 'shield'), item('shield').data)).toBe(30);
    expect(durabilityOf(ref('item', 'arrows'), item('arrows').data)).toBeNull();
    expect(durabilityOf(ref('item', 'rope'), item('rope').data)).toBeNull();
  });

  it('uses own values, rarity and indestructible items', () => {
    const sword = item('longsword').data;
    expect(durabilityOf('campaign:x', { ...sword, durability: { uses: 12 } })).toBe(12);
    expect(durabilityOf('campaign:x', { ...sword, magic: { rarity: 'rare', attunement: false } })).toBe(150);
    expect(durabilityOf('campaign:x', { ...sword, durability: { indestructible: true } })).toBeNull();
  });
});

describe('repair rules', () => {
  it('picks materials, DCs and stages', () => {
    expect(materialOf(ref('item', 'chain-mail'), item('chain-mail').data)).toBe('metal');
    expect(materialOf(ref('item', 'leather-armor'), item('leather-armor').data)).toBe('leather');
    expect(materialOf(ref('item', 'longbow'), item('longbow').data)).toBe('wood');
    expect(materialOf(ref('item', 'padded-armor'), item('padded-armor').data)).toBe('cloth');
    expect(materialOf(ref('item', 'rope'), item('rope').data)).toBeNull();
    // Standard stages: worn 12, badly worn 10, broken 15
    expect([2, 3, 4].map((index) => repairDc(index, 1, STANDARD_STAGES[index].unusable, index === 4))).toEqual([12, 10, 15]);
    expect(worseStage(STANDARD_STAGES, 'good')?.id).toBe('worn');
    expect(worseStage(STANDARD_STAGES, 'broken')).toBeNull();
    expect(betterStage(STANDARD_STAGES, 'worn', 'good')?.id).toBe('good');
    expect(betterStage(STANDARD_STAGES, 'good', 'good')).toBeNull();
    expect(toolOutcome(12, 12)).toEqual({ success: true, materialLost: true });
    expect(toolOutcome(9, 12)).toEqual({ success: false, materialLost: false });
    expect(toolOutcome(7, 12)).toEqual({ success: false, materialLost: true });
    expect(stageShift('srd:item:dagger', 'worn', 'good')).toEqual([
      { ref: 'srd:item:dagger', quantity: -1, condition: 'worn' },
      { ref: 'srd:item:dagger', quantity: 1, condition: 'good' },
    ]);
  });

  it('offers a tool repair only with the fitting tool', () => {
    const base = deriveCharacterSheet(fighterBuild(), srd);
    const input = {
      ref: ref('item', 'chain-mail'),
      data: item('chain-mail').data,
      condition: 'badly-worn',
      stages: STANDARD_STAGES,
      rules: DEFAULT_REPAIR,
      toolAbility: (tool: string) => srd.get('item', tool)?.data.tool?.ability ?? null,
      tried: () => false,
      lineKey: 'k',
    };
    expect(repairOptions({ ...input, sheet: base })).toEqual([]);
    const withTools = { ...base, carried: [...base.equipment.items, { item: ref('item', 'smiths-tools'), quantity: 1 }] };
    const [option] = repairOptions({ ...input, sheet: withTools });
    // Strength check, not proficient; chain mail 75 gp, 10 % material
    expect(option).toMatchObject({ method: 'tool', target: { id: 'worn' }, ability: 'str', bonus: base.abilities.str.modifier, dc: 10, cost: 750, tried: false });
    expect(repairOptions({ ...input, sheet: withTools, rules: { ...DEFAULT_REPAIR, tools: false } })).toEqual([]);
    expect(knownSpellRefs(base)).not.toContain(MENDING);
  });

  it('parses repair settings', () => {
    const settings = { ...defaultConditionSettings(), mode: 'standard' as const, repair: { tools: true, spells: false, rest: 'long' as const, costPercent: 20 } };
    expect(parseConditionSettings(settings)).toEqual(settings);
    expect(parseConditionSettings({ ...settings, repair: { ...settings.repair, rest: 'never' } })).toBeNull();
  });
});

describe('condition changes in the ledger', () => {
  const dagger = ref('item', 'dagger');
  it('allows owners to move stages and pay material', () => {
    expect(changeAllowed(change({ items: stageShift(dagger, 'good', 'worn') }), 'owner', book)).toBe(true);
    expect(changeAllowed(change({ items: stageShift(dagger, 'worn', 'good'), coins: { 'srd:gp': -1 } }), 'owner', book)).toBe(true);
    // Paying 1 gp with 2 gp and 10 sp back is a loss overall
    expect(changeAllowed(change({ items: [], coins: { 'srd:gp': -2, 'srd:sp': 9 } }), 'owner', book)).toBe(true);
  });

  it('refuses gains and unbalanced lines', () => {
    expect(changeAllowed(change({ items: [{ ref: dagger, quantity: 1, condition: 'excellent' }] }), 'owner', book)).toBe(false);
    expect(changeAllowed(change({ items: stageShift(dagger, 'good', 'worn'), coins: { 'srd:gp': 1 } }), 'owner', book)).toBe(false);
    expect(changeAllowed(change({ items: [{ ref: dagger, quantity: -1 }, { ref: dagger, quantity: 1, condition: 'good' }] }), 'owner', book)).toBe(false);
    expect(changeAllowed(change({ items: [] }), 'owner', book)).toBe(false);
    expect(changeAllowed(change({ items: stageShift(dagger, 'good', 'worn') }), 'leader', book)).toBe(false);
  });
});

describe('wear and repair attempts in the play state', () => {
  it('counts wear and starts over at the durability', () => {
    const key = wearKey(ref('item', 'dagger'), 'good');
    let state = emptyPlayState();
    for (let i = 0; i < 29; i++) state = addWear(state, key, 1, 30).state;
    expect(state.wear?.[key]).toBe(29);
    const worn = addWear(state, key, 3, 30);
    expect(worn.worn).toBe(true);
    expect(worn.state.wear?.[key]).toBe(2);
    expect(parsePlayState(worn.state)).toEqual(worn.state);
  });

  it('frees repair attempts at rests', () => {
    const limits = playLimits(deriveCharacterSheet(fighterBuild(), srd), srd, null);
    const state = addRepair(addRepair(emptyPlayState(), 'tool:srd:item:dagger|worn', 'short'), 'spell:srd:item:dagger|worn', 'long');
    expect(parsePlayState(state)).toEqual(state);
    expect(shortRest(state, limits).repairs).toEqual({ 'spell:srd:item:dagger|worn': 'long' });
    expect(longRest(state, limits).repairs).toBeUndefined();
  });
});

const mending: RepairSpell = { ref: MENDING, level: 0, power: MENDING_POWER };

describe('why no repair spell offers a repair', () => {
  const rules = { ...DEFAULT_REPAIR };
  const stages = STANDARD_STAGES;

  it('names the reason: off, none known, or broken', () => {
    expect(spellBlocked({ stages, rules: { ...rules, spells: false }, spells: [mending], condition: 'worn' })).toEqual({ reason: 'off' });
    expect(spellBlocked({ stages, rules, spells: [], condition: 'worn' })).toEqual({ reason: 'unknown' });
    expect(spellBlocked({ stages, rules, spells: [mending], condition: 'broken' })).toEqual({ reason: 'broken' });
    expect(spellBlocked({ stages, rules, spells: [mending], condition: 'worn' })).toBeNull();
    // A spell that repairs broken items
    expect(spellBlocked({ stages, rules, spells: [{ ref: 'campaign:x@1', level: 3, power: { stages: 3, aboveDefault: false, broken: true } }], condition: 'broken' })).toBeNull();
  });
});

describe('repair spells', () => {
  const stage = (id: string) => STANDARD_STAGES.find((entry) => entry.id === id)!;

  it('knows Mending and reads campaign spell powers', () => {
    expect(repairPowerOf(MENDING, null)).toEqual(MENDING_POWER);
    expect(repairPowerOf('srd:spell:fire-bolt', null)).toBeNull();
    const power = { stages: 2, aboveDefault: true, broken: false };
    const data = { ...srd.get('spell', 'srd:spell:fire-bolt')!.data, repair: power };
    expect(repairPowerOf('campaign:mend@1', data)).toEqual(power);
  });

  it('moves up by its stages, up to the default stage unless the spell may go above', () => {
    expect(spellTarget(STANDARD_STAGES, stage('badly-worn'), MENDING_POWER)?.id).toBe('worn');
    expect(spellTarget(STANDARD_STAGES, stage('badly-worn'), { stages: 2, aboveDefault: false, broken: false })?.id).toBe('good');
    expect(spellTarget(STANDARD_STAGES, stage('badly-worn'), { stages: 5, aboveDefault: false, broken: false })?.id).toBe('good');
    expect(spellTarget(STANDARD_STAGES, stage('good'), { stages: 1, aboveDefault: false, broken: false })).toBeNull();
    expect(spellTarget(STANDARD_STAGES, stage('good'), { stages: 1, aboveDefault: true, broken: false })?.id).toBe('excellent');
    expect(spellTarget(STANDARD_STAGES, stage('broken'), { stages: 1, aboveDefault: false, broken: false })).toBeNull();
    expect(spellTarget(STANDARD_STAGES, stage('broken'), { stages: 1, aboveDefault: false, broken: true })?.id).toBe('badly-worn');
  });

  it('lists the repair cantrips a sheet knows', () => {
    const sheet = { spellcastingClasses: [{ knownCantrips: [MENDING], featureCantrips: [], preparedList: ['campaign:fix@1'], alwaysPrepared: [], featureSpells: [] }], spellGroups: [{ cantrips: ['campaign:tinker@1'], spells: [] }] } as unknown as CharacterSheet;
    const powered = { stages: 1, aboveDefault: false, broken: true };
    const spells = cantripRepairSpells(sheet, (spellRef) => {
      const base = srd.get('spell', 'srd:spell:fire-bolt')!.data;
      if (spellRef === 'campaign:fix@1') return { ...base, level: 2, repair: powered };
      if (spellRef === 'campaign:tinker@1') return { ...base, level: 0, repair: powered };
      return null;
    });
    expect(spells.map((spell) => spell.ref).sort()).toEqual(['campaign:tinker@1', MENDING].sort());
  });
});

describe('durability over all stages', () => {
  it('counts every stage down to the first unusable one, one more for excellent items', () => {
    expect(lineDurability(STANDARD_STAGES, 'good', 30, 1)).toEqual({ left: 89, total: 90, stageLeft: 29, stageTotal: 30 });
    expect(lineDurability(STANDARD_STAGES, 'excellent', 30, 0)).toEqual({ left: 120, total: 120, stageLeft: 30, stageTotal: 30 });
    expect(lineDurability(STANDARD_STAGES, 'excellent', 40, 0)?.total).toBe(160);
    expect(lineDurability(STANDARD_STAGES, 'worn', 30, 0)).toEqual({ left: 60, total: 90, stageLeft: 30, stageTotal: 30 });
    expect(lineDurability(STANDARD_STAGES, 'badly-worn', 30, 10)?.left).toBe(20);
    expect(lineDurability(STANDARD_STAGES, 'broken', 30, 0)).toEqual({ left: 0, total: 90, stageLeft: 0, stageTotal: 30 });
  });
});

describe('repairs of small nicks and Mending', () => {
  const base = deriveCharacterSheet(fighterBuild(), srd);
  const tools = { ...base, carried: [...base.equipment.items, { item: ref('item', 'smiths-tools'), quantity: 1 }] };
  const mender = { ...tools, spellcastingClasses: [{ ...(base.spellcastingClasses[0] ?? {}), knownCantrips: [MENDING], featureCantrips: [] }], spellGroups: [] } as unknown as CharacterSheet;
  const input = {
    ref: ref('item', 'chain-mail'),
    data: item('chain-mail').data,
    stages: STANDARD_STAGES,
    rules: DEFAULT_REPAIR,
    toolAbility: (tool: string) => srd.get('item', tool)?.data.tool?.ability ?? null,
    tried: () => false,
    lineKey: 'k',
    perStage: 60,
  };

  it('mends nicks in the default stage for the share of the material', () => {
    expect(repairOptions({ ...input, sheet: tools, condition: 'good', wear: 0 })).toEqual([]);
    const [option] = repairOptions({ ...input, sheet: tools, condition: 'good', wear: 6 });
    // A tenth of the stage worn off: a tenth of 750 cp
    expect(option).toMatchObject({ method: 'tool', target: { id: 'good' }, touchUp: true, dc: NICK_DC, cost: 75 });
  });

  it('lets Mending reach the default stage but never repair broken items', () => {
    const spells = [{ ref: MENDING, level: 0, power: MENDING_POWER }];
    expect(repairOptions({ ...input, sheet: mender, spells, condition: 'worn' }).find((option) => option.method === 'spell')).toMatchObject({ spell: MENDING, target: { id: 'good' } });
    expect(repairOptions({ ...input, sheet: mender, spells, condition: 'good', wear: 3 }).find((option) => option.method === 'spell')).toMatchObject({ target: { id: 'good' }, touchUp: true });
    expect(repairOptions({ ...input, sheet: mender, spells, condition: 'broken' }).some((option) => option.method === 'spell')).toBe(false);
    expect(repairOptions({ ...input, sheet: mender, spells, rules: { ...DEFAULT_REPAIR, spells: false }, condition: 'worn' }).some((option) => option.method === 'spell')).toBe(false);
  });

  it('lets stronger spells repair broken items and go above the default stage as a request', () => {
    const strong = [{ ref: 'campaign:restore@1', level: 3, power: { stages: 3, aboveDefault: true, broken: true } }];
    expect(repairOptions({ ...input, sheet: base, spells: strong, condition: 'broken' }).find((option) => option.method === 'spell')).toMatchObject({ spell: 'campaign:restore@1', target: { id: 'good' } });
    const [above] = repairOptions({ ...input, sheet: base, spells: strong, condition: 'good' }).filter((option) => option.method === 'spell');
    expect(above).toMatchObject({ target: { id: 'excellent' }, aboveDefault: true });
    // Crafted quality (worth more than the full price) is a smith's work, never a spell's
    expect(repairOptions({ ...input, sheet: base, spells: strong, condition: 'excellent' }).filter((option) => option.method === 'spell')).toEqual([]);
  });
});
