import { describe, expect, it } from 'vitest';
import { parseContentData } from '../../srd/schema';
import { applyFields, campaignRefIds, decidedFields, planCopy, planTransfer, remapCampaignRefs, type ConflictDecision, type CopyRow } from '../transfer';

const ME = '0193a1b2-0000-7000-8000-0000000000e1';
const OTHER = '0193a1b2-0000-7000-8000-0000000000e2';
const id = (n: number) => `0193a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;

const row = (n: number, kind: CopyRow['kind'], data: Record<string, unknown>, patch: Partial<CopyRow> = {}): CopyRow => ({
  id: id(n),
  kind,
  visibility: 'party',
  creatorId: ME,
  payload: { v: 1, lineageId: `lineage-${n}`, name: { en: `Row ${n}` }, description: { en: '' }, data },
  ...patch,
});

const counter = () => {
  let next = 100;
  return () => id((next += 1));
};

describe('campaign references', () => {
  it('finds and remaps references anywhere in a value', () => {
    const value = { class: `campaign:${id(1)}@2`, list: [{ feat: `campaign:${id(2)}@1` }, 'srd:feat:alert'] };
    expect([...campaignRefIds(value)]).toEqual([id(1), id(2)]);
    expect(remapCampaignRefs(value, new Map([[id(1), `campaign:${id(9)}@4`]]))).toEqual({
      class: `campaign:${id(9)}@4`,
      list: [{ feat: `campaign:${id(2)}@1` }, 'srd:feat:alert'],
    });
  });
});

describe('planCopy', () => {
  const tidewarden = row(1, 'class', { hitDie: 10 });
  const reef = row(2, 'subclass', { class: `campaign:${id(1)}@3` });

  it('copies what an entry needs first and points the copy at it', () => {
    const plan = planCopy(id(2), [tidewarden, reef], [], ME, counter());
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.steps.map((step) => step.sourceId)).toEqual([id(1), id(2)]);
    expect(plan.steps[1].payload.data?.class).toBe(`campaign:${plan.steps[0].newId}@1`);
    expect(plan.steps[1].payload.lineageId).toBe('lineage-2');
  });

  it('reuses content the target already has with the same lineage', () => {
    const plan = planCopy(id(2), [tidewarden, reef], [{ id: id(50), kind: 'class', lineageId: 'lineage-1', revision: 7 }], ME, counter());
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.steps).toHaveLength(1);
    expect(plan.steps[0].payload.data?.class).toBe(`campaign:${id(50)}@7`);
  });

  it('refuses content of other authors and copies already in the target', () => {
    const foreign = { ...tidewarden, creatorId: OTHER };
    expect(planCopy(id(2), [foreign, reef], [], ME, counter())).toEqual({ ok: false, reason: 'foreign-dependency', names: ['Row 1'] });
    expect(planCopy(id(2), [tidewarden, reef], [{ id: id(51), kind: 'subclass', lineageId: 'lineage-2', revision: 1 }], ME, counter())).toMatchObject({ ok: false, reason: 'already-there' });
    expect(planCopy(id(2), [reef], [], ME, counter())).toMatchObject({ ok: false, reason: 'missing-dependency' });
  });

  it('copies an item without whom it fits, and names only what the target has too', () => {
    const wearers = { species: [{ ref: 'srd:species:dwarf', name: { en: 'Dwarf' } }], classes: [{ ref: `campaign:${id(1)}@3`, name: { en: 'Tidewarden' } }], characters: [id(70)] };
    const mail = row(6, 'item', { weight: 3, wearers });
    const alone = planCopy(id(6), [{ ...tidewarden, creatorId: OTHER }, mail], [], ME, counter());
    if (!alone.ok) throw new Error(alone.reason);
    expect(alone.steps.map((step) => step.payload.data)).toEqual([{ weight: 3, wearers: { species: wearers.species } }]);
    const known = planCopy(id(6), [tidewarden, mail], [{ id: id(50), kind: 'class', lineageId: 'lineage-1', revision: 7 }], ME, counter());
    if (!known.ok) throw new Error(known.reason);
    expect(known.steps[0].payload.data?.wearers).toEqual({ species: wearers.species, classes: [{ ref: `campaign:${id(50)}@7`, name: { en: 'Tidewarden' } }] });
    const named = planCopy(id(7), [row(7, 'item', { wearers: { characters: [id(70)] } })], [], ME, counter());
    expect(named.ok && named.steps[0].payload.data).toEqual({});
    // Only that one fits everybody now
    expect([alone, known, named].map((plan) => plan.ok && plan.unruled)).toEqual([[], [], ['Row 7']]);
  });

  it('brings the DM part of a commoner and names SRD variants for the manifest', () => {
    const profile = row(3, 'commoner', { part: 'profile' });
    const secret = row(4, 'commoner', { part: 'gm', profile: id(3) }, { visibility: 'selected' });
    const variant = row(5, 'species', { speed: 35 }, { payload: { v: 1, lineageId: 'srd:species:human', name: { en: 'Coast Human' }, description: {}, data: { speed: 35 } } });
    const plan = planCopy(id(3), [profile, secret], [], ME, counter());
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.steps.map((step) => step.sourceId)).toEqual([id(3), id(4)]);
    expect(plan.steps[1].payload.data?.profile).toBe(plan.steps[0].newId);
    expect(plan.steps[1].visibility).toBe('gm');
    const copied = planCopy(id(5), [variant], [], ME, counter());
    expect(copied.ok && copied.variants).toEqual({ 'srd:species:human': copied.ok ? copied.steps[0].newId : '' });
  });
});

describe('planTransfer', () => {
  const before = { name: { en: 'Reef Shark' }, data: { ac: 12, hp: 20, traits: [{ key: 'bite', text: { en: 'Bites.' } }] } };
  const after = { name: { en: 'Reef Shark' }, data: { ac: 13, hp: 22, traits: [{ key: 'bite', text: { en: 'Bites hard.' } }, { key: 'swim', text: { en: 'Swims.' } }] } };

  it('applies untouched fields, skips equal ones and finds conflicts', () => {
    const target = { name: { en: 'Reef Shark' }, data: { ac: 13, hp: 30, traits: [{ key: 'bite', text: { en: 'Bites.' } }] } };
    const fields = planTransfer(before, after, target, new Map(), new Set());
    const state = Object.fromEntries(fields.map((field) => [field.path.join('/'), field.state]));
    expect(state).toEqual({ 'data/ac': 'same', 'data/hp': 'conflict', 'data/traits/#bite/text/en': 'apply', 'data/traits/#swim/key': 'apply', 'data/traits/#swim/text/en': 'apply' });

    const patched = applyFields(target, fields.filter((field) => field.state === 'apply').map((field) => ({ path: field.path, value: field.after })));
    expect(patched.data.traits).toEqual([{ key: 'bite', text: { en: 'Bites hard.' } }, { key: 'swim', text: { en: 'Swims.' } }]);
    expect(patched.data.hp).toBe(30);
    expect(target.data.traits).toHaveLength(1);
  });

  it('moves references to the target campaign and blocks unknown ones', () => {
    const refs = new Map([[id(1), `campaign:${id(60)}@2`]]);
    const fields = planTransfer({ data: { class: 'fighter', feat: 'alert' } }, { data: { class: `campaign:${id(1)}@3`, feat: `campaign:${id(2)}@1` } }, { data: { class: 'fighter', feat: 'alert' } }, refs, new Set([id(1), id(2)]));
    expect(fields.find((field) => field.path.join('/') === 'data/class')).toMatchObject({ after: `campaign:${id(60)}@2`, state: 'apply' });
    expect(fields.find((field) => field.path.join('/') === 'data/feat')?.state).toBe('blocked');
  });

  it('removes fields and keyed elements', () => {
    const value = { data: { tags: ['a'], traits: [{ key: 'bite', text: 'x' }], note: 'n' } };
    const patched = applyFields(value, [
      { path: ['data', 'note'], value: undefined },
      { path: ['data', 'traits', '#bite', 'key'], value: undefined },
      { path: ['data', 'traits', '#bite', 'text'], value: undefined },
    ]);
    expect(patched).toEqual({ data: { tags: ['a'], traits: [] } });
  });
});

describe('"Only for" in corrections', () => {
  const dwarf = { ref: 'srd:species:dwarf', name: { en: 'Dwarf' } };
  const elf = { ref: 'srd:species:elf', name: { en: 'Elf' } };
  const smith = { ref: 'srd:class:fighter', name: { en: 'Fighter' } };
  /** A species of the source campaign, which the target knows (1) or lacks (2) */
  const own = (n: number, revision = 1) => ({ ref: `campaign:${id(n)}@${revision}`, name: { en: `Own ${n}` } });
  const there = (revision: number) => ({ ref: `campaign:${id(60)}@${revision}`, name: { en: 'Own 1' } });
  const refs = new Map([[id(1), `campaign:${id(60)}@4`]]);
  const item = (wearers?: Record<string, unknown>) => ({ name: { en: 'Mail' }, data: { weight: 3, ...(wearers ? { wearers } : {}) } });
  const move = (before: object, after: object, target: ReturnType<typeof item>) => {
    const fields = planTransfer(before, after, target, refs, new Set([id(1), id(2)]));
    const patched = applyFields(target, fields.filter(({ state }) => state === 'apply').map(({ path, after: value }) => ({ path, value })));
    expect(parseContentData('item', patched.data)).not.toBeNull();
    return { states: fields.map(({ path, state }) => `${path.at(-1)} ${state}`), wearers: (patched.data as { wearers?: unknown }).wearers };
  };

  it('moves a list as one field, whatever became longer, shorter or another one', () => {
    expect(move(item({ species: [dwarf, elf] }), item({ species: [elf] }), item({ species: [dwarf, elf] }))).toEqual({ states: ['species apply'], wearers: { species: [elf] } });
    expect(move(item({ species: [dwarf] }), item({ species: [dwarf, own(1)] }), item({ species: [dwarf] }))).toEqual({ states: ['species apply'], wearers: { species: [dwarf, there(4)] } });
    // The target names an older revision of its own entry
    expect(move(item({ species: [own(1), dwarf] }), item({ species: [own(1, 3)] }), item({ species: [dwarf, there(2)] }))).toEqual({ states: ['species apply'], wearers: { species: [there(4)] } });
    expect(move(item({ species: [dwarf] }), item({ species: [elf] }), item({ species: [dwarf, elf] })).states).toEqual(['species conflict']);
    expect(move(item({ species: [dwarf] }), item({ species: [elf] }), item({ species: [elf] })).states).toEqual(['species same']);
  });

  it('blocks an entry the target lacks, and lets other corrections through', () => {
    const changed = item({ species: [own(2)] });
    const target = item({ species: [dwarf] });
    expect(move(item({ species: [dwarf] }), changed, target)).toEqual({ states: ['species blocked'], wearers: { species: [dwarf] } });
    expect(move(item({ species: [dwarf] }), { ...changed, data: { ...changed.data, weight: 5 } }, target).states).toEqual(['weight apply', 'species blocked']);
    expect(move(item({ species: [dwarf] }), item({ species: [dwarf, own(2)] }), target).states).toEqual(['species blocked']);
  });

  it('leaves out what was missing at the copy already', () => {
    expect(move(item({ species: [dwarf, own(2)] }), item({ species: [dwarf, elf, own(2)] }), item({ species: [dwarf] }))).toEqual({ states: ['species apply'], wearers: { species: [dwarf, elf] } });
    expect(move(item({ species: [dwarf, own(2)] }), item({ species: [dwarf] }), item({ species: [dwarf] })).states).toEqual([]);
  });

  it('never opens an item to everybody that still asks for something elsewhere', () => {
    expect(move(item({ species: [dwarf, own(2)] }), item({ species: [own(2)] }), item({ species: [dwarf] })).states).toEqual(['species blocked']);
    expect(move(item({ species: [dwarf], classes: [own(2)] }), item({ classes: [own(2)] }), item({ species: [dwarf] })).states).toEqual(['species blocked']);
    expect(move(item({ species: [dwarf], characters: [id(70)] }), item({ characters: [id(70)] }), item({ species: [dwarf] })).states).toEqual(['species blocked']);
  });

  it('keeps the last list when what replaces it is missing or was changed there', () => {
    const target = item({ species: [dwarf] });
    expect(move(target, item({ classes: [smith, own(2)] }), target)).toEqual({ states: ['classes blocked', 'species blocked'], wearers: { species: [dwarf] } });
    expect(move(item({ species: [dwarf], sizes: ['small'] }), item({ sizes: ['medium'] }), target)).toEqual({ states: ['sizes conflict', 'species blocked'], wearers: { species: [dwarf] } });
    // Taking over a conflict never empties it either
    expect(move(item({ species: [elf] }), item({ classes: [own(2)] }), target).states).toEqual(['classes blocked', 'species blocked']);
    // Another list of the target is enough
    expect(move(target, item({ classes: [own(2)] }), item({ species: [dwarf], sizes: ['small'] }))).toEqual({ states: ['classes blocked', 'species apply'], wearers: { sizes: ['small'] } });
  });

  it('takes the rule away with its exceptions, and leaves exceptions to a rule that stays', () => {
    const target = item({ species: [dwarf], characters: [id(80)] });
    expect(move(item({ species: [dwarf], characters: [id(70)] }), item(), target)).toEqual({ states: ['species apply'], wearers: undefined });
    expect(move(item({ species: [dwarf] }), item({ classes: [smith] }), target).wearers).toEqual({ classes: [smith], characters: [id(80)] });
    expect(move(item(), item({ species: [dwarf], sizes: ['small'] }), item()).wearers).toEqual({ species: [dwarf], sizes: ['small'] });
  });
});

describe('conflicts', () => {
  const fields = planTransfer({ name: 'Fog', level: 1, text: 'cold' }, { name: 'Mist', level: 2, text: 'icy' }, { name: 'Fog', level: 3, text: 'warm' }, new Map(), new Set());
  const by = (decisions: Record<string, ConflictDecision>) => (field: (typeof fields)[number]) => decisions[field.path.join('/')];

  it('are written only as decided, never on their own', () => {
    const values = (decisions: Record<string, ConflictDecision>) => Object.fromEntries(decidedFields(fields, by(decisions)).map(({ path, value }) => [path.join('/'), value]));
    expect(values({})).toEqual({ name: 'Mist' });
    expect(values({ level: { kind: 'take' } })).toEqual({ name: 'Mist', level: 2 });
    expect(values({ text: { kind: 'text', value: 'cool' } })).toEqual({ name: 'Mist', text: 'cool' });
  });
});
