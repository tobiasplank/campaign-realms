import { afterEach, describe, expect, it, vi } from 'vitest';
import monsterTable from '../../../data/srd/5.2.1/monsters.json';
import itemTable from '../../../data/srd/5.2.1/items.json';
import { parseContentData, type MonsterData } from '../../srd/schema';
import type { CampaignLibrary } from '../../campaignContent/library';
import { valuesPrint } from '../given';
import { npcStatBlockSheet } from '../statBlock';
import { withUse } from '../blockUses';
import { baseOf, changedTemplate, fromTemplate, likeTemplate, loadTemplate, templateChanged } from '../template';

vi.mock('../../srd/entries', async (original) => ({ ...(await original<typeof import('../../srd/entries')>()), srdEntries: async () => new Map(itemTable.map((row) => [row.slug, row])) }));
afterEach(() => vi.restoreAllMocks());

const ID = '0193a1b2-0000-7000-8000-00000000c0de';
const ASSIGNED = '0193a1b2-0000-7000-8000-000000000001';
const RENEWED = '0193a1b2-0000-7000-8000-000000000002';
const captain = parseContentData('monster', monsterTable.find((row) => row.slug === 'bandit-captain')!.data)!;
const name = { de: 'Rotmäntel-Hauptmann' };
const library = (...entries: unknown[]) => ({ entries }) as unknown as CampaignLibrary;
const creature = (data: MonsterData) => library({ id: ID, kind: 'creature', payload: { name, data } });
const template = async (data: MonsterData = captain) => (await loadTemplate(`campaign:${ID}`, creature(data)))!;

describe('the creature an NPC was made from', () => {
  it('is found among the creatures and commoners of the campaign', async () => {
    expect(await template()).toMatchObject({ kind: 'creature', name, print: await valuesPrint(captain) });
    const commoner = library({ id: 'p', kind: 'commoner', payload: { name, data: { part: 'profile' } } }, { id: ID, kind: 'commoner', payload: { name: {}, data: { part: 'gm', profile: 'p', statBlock: captain } } });
    expect(await loadTemplate(`campaign:${ID}`, commoner)).toMatchObject({ kind: 'commoner', name });
  });

  it('is unknown once it is deleted, damaged or only noted as a commoner', async () => {
    expect(await loadTemplate(`campaign:${ID}`, library())).toBeNull();
    expect(await loadTemplate(`campaign:${ID}`, creature({ ...captain, armorClass: 'x' } as unknown as MonsterData))).toBeNull();
    expect(await loadTemplate('commoner', creature(captain))).toBeNull();
  });

  it('counts only beside the values it was noted for', () => {
    const base = { assigned: ASSIGNED, ref: `campaign:${ID}` };
    expect(baseOf({ assigned: ASSIGNED }, base)).toBe(base);
    expect(baseOf({ assigned: RENEWED }, base)).toBeNull();
    expect(baseOf({}, base)).toBeNull();
  });

  it('is told about once for each of its states', async () => {
    const base = { assigned: ASSIGNED, ref: `campaign:${ID}`, print: await valuesPrint(captain) };
    expect(templateChanged(base, await template())).toBe(false);
    const changed = await template({ ...captain, armorClass: 17 });
    expect(templateChanged(base, changed)).toBe(true);
    const left = { ...base, print: changed.print };
    expect(templateChanged(left, changed)).toBe(false);
    expect(templateChanged(left, await template({ ...captain, armorClass: 18 }))).toBe(true);
    expect(templateChanged({ assigned: ASSIGNED, ref: `campaign:${ID}` }, changed)).toBe(false);
    expect(await changedTemplate(base, creature({ ...captain, armorClass: 17 }))).toEqual({ name, print: changed.print });
    for (const none of [creature(captain), library()]) expect(await changedTemplate(base, none)).toBeNull();
    expect(await changedTemplate({ ...base, ref: 'srd:bandit-captain' }, library())).toBeNull();
  });
});

describe('going back to the creature', () => {
  it('replaces the values and keeps their id, so gear handed out is not offered again', async () => {
    const found = await template();
    const own = npcStatBlockSheet({ de: 'Garrick' }, { ...found.copy.data, armorClass: 12 }, 'creature', ASSIGNED);
    expect(likeTemplate(own, found)).toBe(false);
    const { sheet, base } = fromTemplate(own, found, RENEWED);
    expect(sheet).toMatchObject({ assigned: ASSIGNED, source: 'creature', name });
    expect(base).toEqual({ assigned: ASSIGNED, ref: found.ref, print: found.print });
    expect(likeTemplate(sheet, found)).toBe(true);
  });

  it('lets what rests go on resting, which is no difference to the creature', async () => {
    const found = await template({ ...captain, armorClass: 17 });
    const own = npcStatBlockSheet(name, withUse(captain, 'actions:1', 'rest'), 'creature', ASSIGNED);
    const { sheet } = fromTemplate(own, found, RENEWED);
    expect(sheet.statBlock).toEqual(withUse(found.copy.data, 'actions:1', 'rest'));
    expect(likeTemplate(sheet, found)).toBe(true);
  });

  it('gives them a new id when the creature carries something else', async () => {
    const found = await template({ ...captain, gear: ['longbow'] });
    const own = npcStatBlockSheet(name, (await template()).copy.data, 'creature', ASSIGNED);
    const { sheet, base } = fromTemplate(own, found, RENEWED);
    expect([sheet.assigned, base?.assigned]).toEqual([RENEWED, RENEWED]);
  });
});
