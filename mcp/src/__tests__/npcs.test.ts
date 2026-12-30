import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NpcStatBlockSheet } from '../../../src/lib/npcs/statBlock';
import type { Candidate } from '../../../src/lib/npcs/statBlockSources';
import type { NpcRecord } from '../../../src/lib/npcs/wire';
import type { CampaignKeys } from '../../../src/lib/campaign/keys';
import { deriveDmKeypair, generateCampaignKey } from '../../../src/lib/crypto/campaignKeys';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../../src/lib/crypto/hybridKem';
import type { Identity } from '../../../src/lib/crypto/identity';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../../src/lib/crypto/signing';
import { openNpcSection } from '../../../src/lib/npcs/client';
import { runCancellable } from '../cancel';
import { installRuntime } from '../runtime';
import type { ToolContext } from '../tools/context';
import { findStatBlock, npcLine, npcStory, NPC_STORY_FIELDS, npcTools, shownNpcs, statBlockText, unfinishedNpc } from '../tools/npcs';

vi.mock('../../../src/lib/campaignContent/library', () => ({ loadCampaignLibrary: async () => ({}) }));
vi.mock('../../../src/lib/companions/creatures', () => ({ loadMonsterIndex: async () => [{}] }));
vi.mock('../../../src/lib/npcs/statBlock', async (original) => ({ ...(await original<object>()), parseNpcStatBlockSheet: (value: unknown) => value }));
vi.mock('../../../src/lib/npcs/statBlockSources', () => ({
  campaignCandidates: async () => [],
  srdCandidates: () => ['wolf', 'bear'].map((slug) => ({ key: `srd:${slug}`, names: [slug] })),
  copiedStatBlock: async ({ key }: { key: string }, assigned: string) => ({ sheet: { of: key, assigned }, base: null }),
}));

const ID = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const MEMBER = '01a240ba-49b1-7b35-aa51-8d1cce39a2ff';

const candidate = (key: string, ...names: string[]): Candidate => ({ key, source: key.startsWith('srd:') ? 'srd' : 'creature', label: names[0], names, challengeRating: 1, picture: { creatureType: null }, load: async () => null });
const CANDIDATES = [candidate(`creature:${ID}`, 'Marsh Guard', 'Marschwache'), candidate(`commoner:${MEMBER}`, 'Wolf'), candidate('srd:bandit-captain', 'Bandit Captain', 'Banditenhauptmann'), candidate('srd:wolf', 'Wolf')];

describe('NPC tools (plan MCP server)', () => {
  it('takes the story without its secrets', () => {
    expect(NPC_STORY_FIELDS).not.toContain('secrets');
    expect(npcStory({ story: { ideals: 'Order' } }).fields).toMatchObject({ ideals: 'Order', backstory: '', secrets: '' });
    expect(npcStory({}).fields.secrets).toBe('');
    expect(() => npcStory({ story: { secrets: 'x' } })).toThrow(/plan_write/);
    expect(() => npcStory({ story: { hobby: 'x' } })).toThrow();
    expect(() => npcStory({ story: 'x' })).toThrow();
    expect(() => npcStory({ story: { ideals: 'x'.repeat(4001) } })).toThrow();
  });

  it('finds a stat block by key, id, slug or name', () => {
    expect(findStatBlock(CANDIDATES, ID).key).toBe(`creature:${ID}`);
    expect(findStatBlock(CANDIDATES, 'marschwache').key).toBe(`creature:${ID}`);
    expect(findStatBlock(CANDIDATES, 'bandit-captain').key).toBe('srd:bandit-captain');
    expect(findStatBlock(CANDIDATES, 'Bandit Captain').key).toBe('srd:bandit-captain');
    expect(findStatBlock(CANDIDATES, `commoner:${MEMBER}`).key).toBe(`commoner:${MEMBER}`);
  });

  it('writes nothing for an unknown stat block and asks when a name fits several', () => {
    expect(() => findStatBlock(CANDIDATES, 'Nobody')).toThrow(/Nothing was written/);
    const twins = [candidate(`creature:${ID}`, 'Night Hound'), candidate(`creature:${MEMBER}`, 'Night Hound')];
    expect(() => findStatBlock(twins, 'Night Hound')).toThrow(new RegExp(`creature:${ID}, creature:${MEMBER}`));
  });

  it('lists what the players know and who runs the NPC', () => {
    const record = (settings: Partial<NpcRecord['settings']>) => ({ id: ID, settings: { revealed: false, controllerId: null, canPlay: false, combat: 'none', ...settings } }) as NpcRecord;
    expect(npcLine({ record: record({}), name: 'Mara', role: 'Baker' }, MEMBER, true)).toBe(`- ${ID} "Mara" (Baker, hidden from the players, no combat values)`);
    expect(npcLine({ record: record({ revealed: true, controllerId: MEMBER, combat: 'statblock' }), name: null, role: '' }, MEMBER, true)).toBe(`- ${ID} (name not readable) (known to the players, stat block, assigned to this member)`);
    expect(npcLine({ record: record({ revealed: true, combat: 'build' }), name: 'Mara', role: '' }, MEMBER, false)).toBe(`- ${ID} "Mara" (known to the players)`);
    const hidden = { record: record({}), name: null, role: '' };
    expect([shownNpcs([hidden], false), shownNpcs([hidden], true)]).toEqual([[], [hidden]]);
  });

  it('sums a stat block up without its rules texts', () => {
    const ability = { save: 0, score: 10 };
    const sheet = {
      version: 1,
      kind: 'statblock',
      name: { en: 'Marsh Guard', de: 'Marschwache' },
      source: 'creature',
      statBlock: {
        typeLine: { en: 'Medium Humanoid, Neutral' },
        challengeRating: 0.5,
        armorClass: 14,
        hitPoints: { average: 11, formula: '2d8 + 2' },
        speedText: { en: '30 ft.' },
        abilities: { str: { save: 2, score: 14 }, dex: ability, con: ability, int: ability, wis: ability, cha: ability },
        sections: { actions: { entries: [{ name: { en: 'Pike' }, text: { en: 'A long rules text.' } }] } },
      },
    } as unknown as NpcStatBlockSheet;
    const text = statBlockText(sheet, 'de');
    expect(text).toContain('Marschwache');
    expect(text).toContain('Armor Class 14, Hit Points 11 (2d8 + 2)');
    expect(text).toContain('STR 14');
    expect(text).toContain('actions: Pike');
    expect(text).not.toContain('rules text');
  });
});

/** A campaign server behind the assistant's own gate (runtime.ts), so a write it may not send fails here too */
describe('an NPC that could not be written in one go', () => {
  const CAMPAIGN = '01a240ba-49b1-7b35-aa51-000000000001';
  const NPCS = `/api/campaigns/${CAMPAIGN}/npcs`;
  const records: NpcRecord[] = [];
  /** The writes that fail: "row", a section or an action */
  const failing = new Set<string>();
  let onWrite: (() => void) | null = null;
  const before = { fetch: globalThis.fetch, storage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage') };
  let identity: Identity;
  let keys: CampaignKeys;
  let tools: ReturnType<typeof npcTools>;
  const list = () => ({ records: structuredClone(records), signers: { [MEMBER]: { ed25519PublicKey: identity.publicKeys.ed25519PublicKey, mldsaPublicKey: identity.publicKeys.mldsaPublicKey } }, dmIds: [MEMBER], memberKeys: {} });

  const addRow = (updatedAt = new Date().toISOString()) => {
    const row = { id: `01a240e4-26d7-79b3-b850-00000000000${records.length}`, publicId: `npc${records.length}`, status: 'draft', keyVersion: 1, campaignId: CAMPAIGN, ownerId: MEMBER, createdAt: updatedAt, updatedAt, settings: { revealed: false, controllerId: null, canPlay: false, combat: 'none' }, sections: {} } satisfies NpcRecord;
    records.push(row);
    return row;
  };
  const answer = (path: string, body: Record<string, unknown>) => {
    onWrite?.();
    const step = String(body.section ?? body.action ?? 'row');
    if (failing.has(step)) return Response.json({ success: false, error: `refused ${step}` }, { status: 500 });
    if (path === NPCS) return Response.json({ success: true, ...addRow() });
    const record = records.find((entry) => path.endsWith(entry.id));
    if (!record) return Response.json({ success: false, error: 'gone' }, { status: 404 });
    if (body.action === 'status') record.status = 'complete';
    if (body.action === 'combat') record.settings.combat = 'statblock';
    if (body.action === 'section') {
      const section = body.section as 'card';
      if (record.sections[section]) return Response.json({ success: false, error: 'conflict' }, { status: 409 });
      record.sections[section] = { envelope: body.envelope as never, signedBy: MEMBER, grants: [{ recipientKind: 'campaign_gm', campaignKeyVersion: 1, wrappedKey: body.dmWrappedKey as string }] };
    }
    return Response.json({ success: true });
  };

  beforeAll(async () => {
    const hybrid = generateHybridKeypair();
    const signing = generateSigningKeypair();
    const signingKeys = serializeSigningPrivateKeys(signing);
    identity = { userId: MEMBER, publicKeys: { ...serializePublicKeys(hybrid), ...serializeSigningPublicKeys(signing) }, privateKeys: { ...serializePrivateKeys(hybrid), ...signingKeys }, signingKeys };
    const dmKeypair = await deriveDmKeypair(generateCampaignKey(), CAMPAIGN, 1);
    keys = { campaignId: CAMPAIGN, keys: {}, dmKeypair, state: { versions: { campaign: 1, dm: 1 }, dmPublicKeys: dmKeypair.publicKeys } } as unknown as CampaignKeys;
    const session = { open: async () => ({ summary: { id: CAMPAIGN, role: 'dm' }, keys, identity }) };
    tools = npcTools({ session, origin: 'https://realms.test' } as unknown as ToolContext);
    installRuntime(new URL('https://realms.test'), async (input, init) => {
      const { pathname } = new URL(String(input));
      return init?.method === 'POST' ? answer(pathname, JSON.parse(String(init.body)) as Record<string, unknown>) : Response.json({ success: true, ...list() });
    });
  });
  afterAll(() => {
    globalThis.fetch = before.fetch;
    if (before.storage) Object.defineProperty(globalThis, 'localStorage', before.storage);
  });
  beforeEach(() => {
    records.length = 0;
    failing.clear();
    onWrite = null;
  });

  const call = async (name: string, input: Record<string, unknown>) => {
    const tool = tools.find((entry) => entry.name === name);
    if (!tool) throw new Error('no such tool');
    const { text, isError } = await tool.call({ campaign: 'abcdefghjk', ...input });
    return { text, refused: isError === true };
  };
  const stored = async (section: 'card' | 'story', index = 0) => {
    const opened = await openNpcSection(records[index], section, list(), keys, identity);
    if (!opened.ok) throw new Error(opened.reason);
    return opened.value;
  };
  const mara = { name: 'Mara', role: 'Baker', story: { ideals: 'Bread for all' }, statBlock: 'wolf' };
  const whole = { status: 'complete', settings: { combat: 'statblock' }, sections: { card: {}, story: {}, sheet: {}, state: {} } };

  it.each(['card', 'story', 'status'])('is finished by the next attempt when "%s" failed', async (step) => {
    failing.add(step);
    const failed = await call('npc_create', mara);
    expect(failed.refused).toBe(true);
    for (const part of [records[0].id, '/npc0', 'Still missing', 'npc_create again']) expect(failed.text).toContain(part);
    failing.clear();
    const again = await call('npc_create', mara);
    expect(again.text).toContain('Finished the NPC');
    expect(again.text).not.toContain('not stored');
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject(whole);
    expect(await stored('card')).toMatchObject({ name: 'Mara', classLabel: 'Baker' });
    expect(await stored('story')).toMatchObject({ fields: { ideals: 'Bread for all' } });
  });

  it('keeps the texts a draft already holds and says so', async () => {
    failing.add('status');
    await call('npc_create', mara);
    failing.clear();
    const again = await call('npc_create', { ...mara, role: 'Miller', story: { ideals: 'Flour for all', bonds: 'The mill' } });
    expect(again.refused).toBe(false);
    expect(again.text).toContain('stored that part already: role (holds another text), story: ideals (holds another text), story: bonds (is still empty)');
    expect(records[0]).toMatchObject(whole);
    expect(await stored('card')).toMatchObject({ classLabel: 'Baker' });
  });

  it('says what of it could not be opened instead of leaving it out', async () => {
    await call('npc_create', mara);
    const { id } = records[0];
    for (const section of ['story', 'sheet'] as const) for (const grant of records[0].sections[section]?.grants ?? []) grant.campaignKeyVersion = 2;
    const { text } = await call('npc_read', { id });
    expect(text).toContain('The story exists but could not be opened');
    expect(text).toContain('The stat block exists but could not be opened');
    delete records[0].sections.story;
    expect((await call('npc_read', { id })).text).toContain('No story is stored.');
  });

  it('is written to its end when the user cancels on the way, and not begun after that', async () => {
    const controller = new AbortController();
    onWrite = () => controller.abort();
    await runCancellable(controller.signal, () => call('npc_create', mara));
    expect(records[0]).toMatchObject(whole);
    expect((await runCancellable(controller.signal, () => call('npc_create', { ...mara, name: 'Tom' }))).refused).toBe(true);
    expect(records).toHaveLength(1);
  });

  it.each(['sheet', 'state', 'combat'])('gets the rest of its stat block from npc_statblock when "%s" failed', async (step) => {
    failing.add(step);
    expect((await call('npc_create', mara)).text).toContain('call npc_statblock with the same stat block');
    failing.clear();
    const id = records[0].id;
    if (step !== 'sheet') expect((await call('npc_statblock', { id, statBlock: 'bear' })).text).toContain('other combat values');
    expect(await call('npc_statblock', { id, statBlock: 'wolf' })).toMatchObject({ refused: false });
    expect(records[0]).toMatchObject(whole);
  });

  it('makes two NPCs of two calls at once', async () => {
    await Promise.all([call('npc_create', mara), call('npc_create', { ...mara, name: 'Tom' })]);
    expect([await stored('card', 0), await stored('card', 1)]).toMatchObject([{ name: 'Mara' }, { name: 'Tom' }]);
  });

  it('never makes a second one of a name out of an old draft without a name', async () => {
    addRow('2026-12-01T12:00:00Z');
    await call('npc_create', mara);
    expect(records).toHaveLength(1);
    addRow('2026-12-01T12:00:00Z');
    expect((await call('npc_create', mara)).text).toContain('exists already');
    expect(records[1]).toMatchObject({ status: 'draft', sections: {} });
  });

  it('leaves drafts alone that another window or member is writing', () => {
    const now = Date.parse('2026-12-29T12:00:00Z');
    const draft = (patch: object, name: string | null = null) => ({ record: { id: ID, status: 'draft', ownerId: MEMBER, updatedAt: '2026-12-29T11:00:00Z', settings: { controllerId: null }, sections: name === null ? {} : { card: {} }, ...patch } as unknown as NpcRecord, name, role: '' });
    const fresh = { updatedAt: '2026-12-29T11:59:30Z' };
    expect(unfinishedNpc([draft({})], 'Mara', MEMBER, now)).toMatchObject({ named: false, busy: false });
    expect(unfinishedNpc([draft(fresh)], 'Mara', MEMBER, now)).toBeNull();
    expect(unfinishedNpc([draft(fresh)], 'Mara', MEMBER, now, new Set([ID]))).toMatchObject({ busy: false });
    expect(unfinishedNpc([draft({}), draft(fresh, 'Mara')], 'mara', MEMBER, now)).toMatchObject({ named: true, busy: true });
    expect(unfinishedNpc([draft({ ownerId: ID }), draft({}, 'Tom'), draft({ status: 'complete' }, 'Mara')], 'Mara', MEMBER, now)).toBeNull();
  });
});
