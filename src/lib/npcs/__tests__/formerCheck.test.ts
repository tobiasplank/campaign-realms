/** NPC values of a member who deleted their account: possible ones are taken by a DM's browser, the others wait */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import { emptyRulesetManifest } from '../../campaignContent/payload';
import type { Identity } from '../../crypto/identity';
import { emptyStatBlockPlay } from '../statBlock';
import type { NpcRecord } from '../wire';
import { fighterBuild, loadSrdSources, ref, srd } from '../../rules/srd521/__tests__/fixtures';

const remote = vi.hoisted(() => ({ fetch: vi.fn(), open: vi.fn(), vouch: vi.fn(), library: vi.fn(), sources: vi.fn() }));
vi.mock('../client', () => ({ fetchNpcs: remote.fetch, openNpcSection: remote.open, openNpcSectionWith: remote.open }));
vi.mock('../../closing/confirm', () => ({ vouchFor: remote.vouch }));
vi.mock('../../campaignContent/library', () => ({ loadCampaignLibrary: remote.library }));
vi.mock('../../srd/wizardSources', () => ({ loadWizardSources: remote.sources }));

const { blockDoubt, buildDoubts, npcDoubts } = await import('../formerCheck');
const { fetchCheckedNpcs, valuesWait } = await import('../formerValues');

const OWN = 'campaign:0192aaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee';
const identity = {} as unknown as Identity;
const keys = { dmKeypair: {} } as unknown as CampaignKeys;
const codes = (build: Parameters<typeof buildDoubts>[0]) => buildDoubts(build, srd).map(({ code }) => code);

type Combat = 'statblock' | 'build' | 'none';
const gone = (state = 'unconfirmed') => ({ envelope: { sig: '' }, origin: { state } });
const npc = (id: string, combat: Combat = 'statblock', sections: object = { sheet: gone(), state: gone(), story: gone() }) => ({ id, settings: { combat }, sections }) as unknown as NpcRecord;
const block = (average: number) => ({ statBlock: { hitPoints: { average, formula: '8d8+16' } } });
/** What opens: by NPC and section */
let values: Record<string, { sheet: unknown; state?: unknown }>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  values = { guard: { sheet: block(52), state: emptyStatBlockPlay() } };
  remote.sources.mockResolvedValue(loadSrdSources());
  remote.library.mockResolvedValue({ entries: [], ruleset: { manifest: emptyRulesetManifest() } });
  remote.open.mockImplementation(async (record: NpcRecord, section: 'sheet' | 'state') => {
    const value = values[record.id][section];
    const waits = record.sections[section]?.origin?.state === 'unconfirmed';
    return value ? { ok: true, value, handle: {}, ...(waits ? { former: { state: 'unconfirmed', by: '', seen: `${record.id}-${section}` } } : {}) } : { ok: false, reason: 'damaged' };
  });
});

describe('what is possible', () => {
  it('is what the Hit Dice of a stat block can give', () => {
    expect([24, 52, 80].map((average) => blockDoubt(block(average).statBlock))).toEqual([null, null, null]);
    expect(blockDoubt(block(81).statBlock)).toEqual({ average: 81, formula: '8d8+16', min: 24, max: 80 });
    expect(blockDoubt(block(23).statBlock)).not.toBeNull();
  });

  it('is a sheet that breaks no rule, also an unfinished one', () => {
    expect(codes(fighterBuild())).toEqual([]);
    expect(codes({ ...fighterBuild(), species: null })).toEqual([]);
    expect(codes({ ...fighterBuild(), abilities: { method: 'standard-array', base: { str: 18, dex: 18, con: 18, int: 18, wis: 18, cha: 18 } } })).toContain('abilities.not-standard-array');
    const build = fighterBuild();
    expect(codes({ ...build, choices: { ...build.choices, 'class.skills': ['arcana', 'insight'] } })).toEqual(['choice.invalid']);
  });

  it('does not depend on homebrew being there, but homebrew excuses no impossible score', () => {
    const build = fighterBuild();
    expect(codes({ ...build, class: OWN })).toEqual([]);
    expect(codes({ ...build, choices: { ...build.choices, 'species.trait.versatile.feat': [OWN] } })).toEqual([]);
    expect(codes({ ...build, class: OWN, abilities: { method: 'point-buy', base: { str: 30, dex: 8, con: 8, int: 8, wis: 8, cha: 8 } } })).toEqual(['abilities.point-buy-range']);
    expect(codes({ ...build, class: ref('class', 'nobody') })).toContain('content.unknown');
  });
});

describe('taking values nobody confirmed in time', () => {
  const run = (...records: NpcRecord[]) => {
    remote.fetch.mockResolvedValueOnce({ records }).mockResolvedValue({ records, again: true });
    return fetchCheckedNpcs('c', keys, identity);
  };

  it('vouches for exactly the sheet and play state that were checked, never for the texts', async () => {
    expect(await run(npc('guard'))).toHaveProperty('again');
    expect(remote.vouch.mock.calls).toEqual([['c', [{ id: 'guard', seen: 'guard-sheet' }, { id: 'guard', seen: 'guard-state' }]]]);
  });

  it('leaves impossible values to a DM and says which', async () => {
    values.guard.sheet = block(900);
    const list = await run(npc('guard'));
    expect(remote.vouch).not.toHaveBeenCalled();
    expect((await npcDoubts('c', list.records, list, keys, identity)).get('guard')).toEqual({ kind: 'statblock', hitPoints: { average: 900, formula: '8d8+16', min: 24, max: 80 } });
  });

  it('leaves what does not open alone, and goes on with the others', async () => {
    values.torn = { sheet: null };
    values.lost = { sheet: block(52) };
    values.scout = { sheet: block(30), state: emptyStatBlockPlay() };
    await run(npc('torn'), npc('lost'), npc('scout'));
    expect(remote.vouch.mock.calls.map(([, rows]) => rows[0].id)).toEqual(['scout']);
  });

  it('checks a sheet with class levels against the campaign, and takes nothing while that can not be loaded', async () => {
    values.sir = { sheet: { build: fighterBuild() }, state: {} };
    remote.library.mockRejectedValueOnce(new Error('offline'));
    await run(npc('sir', 'build'));
    expect(remote.vouch).not.toHaveBeenCalled();
    await run(npc('sir', 'build'));
    expect(remote.vouch).toHaveBeenCalledTimes(1);
  });

  it('asks nothing where nothing waits, the NPC is not meant, or the browser is no DM', async () => {
    const signed = { envelope: { sig: 'x' }, origin: { state: 'unconfirmed' } };
    expect([npc('a', 'statblock', { sheet: signed, state: gone('vouched') }), npc('b', 'none'), npc('c', 'statblock', { story: gone() })].map(valuesWait)).toEqual([false, false, false]);
    remote.fetch.mockResolvedValue({ records: [npc('guard')] });
    await fetchCheckedNpcs('c', keys, identity, ['other']);
    await fetchCheckedNpcs('c', { dmKeypair: null } as unknown as CampaignKeys, identity);
    expect(remote.open).not.toHaveBeenCalled();
    expect(remote.fetch).toHaveBeenCalledTimes(2);
  });
});
