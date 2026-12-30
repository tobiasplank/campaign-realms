import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from '../../../i18n/en';
import { generateRawAesKey } from '../../crypto/aes';
import { openSection, sealSection, type CharacterSectionName, type SectionEnvelope } from '../../crypto/characterSections';
import { deriveDmKeypair, generateCampaignKey } from '../../crypto/campaignKeys';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import { base64ToBytes, bytesToBase64 } from '../../crypto/encoding';
import { encryptPortrait, unwrapKeyForDm, wrapKeyForOwner } from '../../crypto/keyWrap';
import type { Identity } from '../../crypto/identity';
import type { CampaignKeys } from '../../campaign/keys';
import { emptyPlayState, parsePlayState } from '../../play/state';
import { fighterBuild } from '../../rules/srd521/__tests__/fixtures';
import { parseCharacterStory } from '../../rules/srd521/parse';
import { ownerContext } from '../client';
import { convertToNpc, fetchNpcBlockers } from '../convertToNpc';
import { needsSheet, npcBlockerTexts, resolveText, type NpcBlocker } from '../npcBlockers';
import type { CharacterRecord } from '../wire';

const CHARACTER = '0193a1b2-0000-7000-8000-00000000c0de';
const CAMPAIGN = '0193a1b2-0000-7000-8000-000000000001';
const FIGHT = '0193a1b2-0000-7000-8000-0000000000f1';
const OTHER = '0193a1b2-0000-7000-8000-0000000000f2';

function identity(userId: string): Identity {
  const hybrid = generateHybridKeypair();
  const signing = generateSigningKeypair();
  const signingKeys = serializeSigningPrivateKeys(signing);
  return { userId, publicKeys: { ...serializePublicKeys(hybrid), ...serializeSigningPublicKeys(signing) }, privateKeys: { ...serializePrivateKeys(hybrid), ...signingKeys }, signingKeys };
}

const dm = identity('0193a1b2-0000-7000-8000-0000000000aa');
const card = { version: 1, name: 'Ash', portrait: null, art: 'species-human', classLabel: 'Fighter', speciesLabel: 'Human', level: 3 };
const sheet = { version: 1, build: { ...fighterBuild(), level: 3 }, notes: '' };
const state = { ...emptyPlayState(), damage: 4, encounter: { id: FIGHT, seq: 9 } };

async function setUp(values: Partial<Record<CharacterSectionName, unknown>>) {
  const dmKeypair = await deriveDmKeypair(generateCampaignKey(), CAMPAIGN, 1);
  const keys = { campaignId: CAMPAIGN, keys: { campaign: { key: generateCampaignKey(), version: 1 } }, dmKeypair, state: { versions: { campaign: 1, dm: 1 }, dmPublicKeys: dmKeypair.publicKeys } } as unknown as CampaignKeys;
  const sections: CharacterRecord['sections'] = {};
  for (const [name, value] of Object.entries(values)) {
    const section = name as CharacterSectionName;
    const key = generateRawAesKey();
    const envelope = await sealSection(key, { characterId: CHARACTER, section, keyVersion: 1, revision: 4 }, value, dm.signingKeys);
    sections[section] = { envelope, wrappedKey: await wrapKeyForOwner(key, ownerContext(CHARACTER, section, 1, dm), dm.publicKeys) };
  }
  const record: CharacterRecord = { id: CHARACTER, publicId: 'abcdefghjk', status: 'complete', keyVersion: 1, campaignId: CAMPAIGN, rekeyRequired: false, ruleset: 'srd-5.2.1', updatedAt: '2026-12-23T12:00:00Z', sections, shares: [] };
  return { keys, dmKeypair, record };
}

interface Sent {
  sections: { section: CharacterSectionName; envelope: SectionEnvelope }[];
  grants: { section: CharacterSectionName; campaignKeyVersion: number; wrappedKey: string }[];
}

function stubApi(answer: unknown = { success: true, publicId: 'abcdefghjk' }, status = 200) {
  const sent: { url: string; body: Sent | null }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    sent.push({ url, body: init.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(answer), { status, headers: { 'Content-Type': 'application/json' } });
  });
  return sent;
}

afterEach(() => vi.unstubAllGlobals());

describe('turning a character into an NPC', () => {
  it('seals all four sections with new keys for the DM key only', async () => {
    const { keys, dmKeypair, record } = await setUp({ card, sheet, state });
    const sent = stubApi();
    expect(await convertToNpc(record, dm, keys)).toBe('abcdefghjk');
    const { sections, grants } = sent[0].body!;
    expect(sections.map((entry) => entry.section).sort()).toEqual(['card', 'sheet', 'state', 'story']);
    expect(grants.map((grant) => Object.keys(grant).sort().join())).toEqual(Array(4).fill('campaignKeyVersion,section,wrappedKey'));

    const open = async (section: CharacterSectionName) => {
      const { envelope } = sections.find((entry) => entry.section === section)!;
      const { wrappedKey } = grants.find((grant) => grant.section === section)!;
      const key = await unwrapKeyForDm(wrappedKey, { characterId: CHARACTER, section, keyVersion: 2, recipientKind: 'campaign_gm', recipientId: CAMPAIGN }, dmKeypair.privateKeys);
      return { revision: envelope.revision, value: (await openSection(key, { characterId: CHARACTER, section, keyVersion: 2, revision: envelope.revision }, envelope, dm.publicKeys)).value };
    };
    expect(await open('card')).toEqual({ revision: 5, value: card });
    // A story that was never written starts empty at its first revision
    const story = await open('story');
    expect(story.revision).toBe(1);
    expect(parseCharacterStory(story.value)).not.toBeNull();
    // The damage stays, the marker of the fight goes
    const play = parsePlayState((await open('state')).value);
    expect(play?.damage).toBe(4);
    expect(play).not.toHaveProperty('encounter');
  });

  describe('with a portrait', () => {
    const portrait = { path: 'old/file.bin', key: bytesToBase64(generateRawAesKey()) };
    /** Answers of the conversion in their order: a status, or null when the answer gets lost */
    const server = async (...answers: (number | null)[]) => {
      const calls = { copies: 0, deleted: [] as string[] };
      const bytes = await encryptPortrait(new Uint8Array([1, 2, 3]), base64ToBytes(portrait.key));
      vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
        if (init.method === 'DELETE') calls.deleted.push(url.split('/').slice(-2).join('/'));
        if (url.endsWith('/upload')) return Response.json({ path: `new/${(calls.copies += 1)}.bin` });
        if (!url.endsWith('/npc')) return new Response(bytes.slice().buffer);
        const status = answers.shift();
        if (!status) throw new TypeError('Failed to fetch');
        return Response.json(status === 200 ? { success: true, publicId: 'abcdefghjk' } : { success: false, error: 'x' }, { status });
      });
      return calls;
    };

    it('removes the copy when the server refused, and the old file when it did not', async () => {
      const { keys, record } = await setUp({ card: { ...card, portrait }, sheet, state });
      const refused = await server(403);
      await expect(convertToNpc(record, dm, keys)).rejects.toThrow();
      expect(refused.deleted).toEqual(['new/1.bin']);
      const done = await server(200);
      await convertToNpc(record, dm, keys);
      expect(done.deleted).toEqual(['old/file.bin']);
    });

    it('keeps the copy while nobody knows, and takes it again', async () => {
      const { keys, record } = await setUp({ card: { ...card, portrait }, sheet, state });
      const calls = await server(null, 502, 200);
      await expect(convertToNpc(record, dm, keys)).rejects.toThrow();
      await expect(convertToNpc(record, dm, keys)).rejects.toThrow();
      expect(calls.deleted).toEqual([]);
      await convertToNpc(record, dm, keys);
      expect(calls).toEqual({ copies: 1, deleted: ['old/file.bin'] });
    });

    it('keeps the copy when a later try is refused: the first one may have made the NPC', async () => {
      const { keys, record } = await setUp({ card: { ...card, portrait }, sheet, state });
      const calls = await server(null, 409);
      await expect(convertToNpc(record, dm, keys)).rejects.toThrow();
      await expect(convertToNpc(record, dm, keys)).rejects.toThrow();
      expect(calls).toEqual({ copies: 1, deleted: [] });
    });
  });

  it('sends nothing when a section is damaged or the campaign is another one', async () => {
    const { keys, record } = await setUp({ card, sheet: { version: 1, broken: true } });
    const sent = stubApi();
    await expect(convertToNpc(record, dm, keys)).rejects.toThrow('damaged');
    await expect(convertToNpc({ ...record, campaignId: OTHER }, dm, keys)).rejects.toThrow('not assigned');
    expect(sent).toEqual([]);
  });

  it('names the fights the character never joined only when there are some', async () => {
    const { keys, record } = await setUp({ card, sheet, state });
    const sent = stubApi();
    await convertToNpc(record, dm, keys);
    await convertToNpc(record, dm, keys, [{ id: FIGHT, seq: 12 }]);
    // A server of the release before refuses a field it doesn't know
    expect(sent[0].body).not.toHaveProperty('absent');
    expect(sent[1].body).toHaveProperty('absent', [{ id: FIGHT, seq: 12 }]);
  });

  it('removes the old portrait after the change, the copy only when the server said no', async () => {
    const fileKey = generateRawAesKey();
    const stored = await encryptPortrait(new Uint8Array([1, 2, 3]), fileKey);
    const { keys, record } = await setUp({ card: { ...card, portrait: { path: '0193a1b2-0000-7000-8000-0000000000aa/old.bin', key: bytesToBase64(fileKey) } }, sheet, state });
    const removed = async (answer: () => Response) => {
      const paths: string[] = [];
      vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
        if (init.method === 'DELETE') paths.push(url.split('/').slice(-2).join('/'));
        if (init.method === 'DELETE') return Response.json({ success: true });
        if (url.endsWith('old.bin')) return new Response(stored.slice().buffer);
        return url.endsWith('/upload') ? Response.json({ success: true, path: '0193a1b2-0000-7000-8000-000000000001/new.bin' }) : answer();
      });
      await convertToNpc(record, dm, keys).catch(() => undefined);
      return paths;
    };
    expect(await removed(() => Response.json({ success: false, error: 'in a fight' }, { status: 409 }))).toEqual(['0193a1b2-0000-7000-8000-000000000001/new.bin']);
    // The answer got lost or came as an error of the way there: the NPC may be stored and name the copy
    expect(await removed(() => Response.json({}, { status: 502 }))).toEqual([]);
    expect(
      await removed(() => {
        throw new TypeError('Failed to fetch');
      }),
    ).toEqual([]);
    // Last: from then on the browser knows the newer revisions
    expect(await removed(() => Response.json({ success: true, publicId: 'abcdefghjk' }))).toEqual(['0193a1b2-0000-7000-8000-0000000000aa/old.bin']);
  });

  it('reads only blockers it knows', async () => {
    const check = { blockers: [{ reason: 'fight_paused', refId: FIGHT }, { reason: 'request', refId: null }], untracked: [FIGHT] };
    stubApi({ success: true, ...check });
    expect(await fetchNpcBlockers(CHARACTER)).toEqual(check);
    stubApi({ success: true, blockers: [{ reason: 'mood', refId: null }], untracked: [] });
    await expect(fetchNpcBlockers(CHARACTER)).rejects.toThrow();
  });
});

describe('what stands in the way', () => {
  const t = en.toNpc;
  const names = { character: 'Ash', fight: (id: string) => (id === FIGHT ? 'Ambush' : null), other: (id: string) => (id === OTHER ? 'Bram' : null) };

  it('names fights and the other side of a trade where they can be read', () => {
    const blockers: NpcBlocker[] = [
      { reason: 'fight_paused', refId: FIGHT },
      { reason: 'fight_result', refId: OTHER },
      { reason: 'trade', refId: OTHER },
      { reason: 'trade', refId: FIGHT },
      { reason: 'transfer', refId: null },
      { reason: 'fight_unsure', refId: FIGHT },
      { reason: 'fight_unsure', refId: null },
    ];
    const texts = npcBlockerTexts(blockers, names, t.blockers);
    expect(texts[0]).toBe('Ash is part of the paused fight "Ambush".');
    expect(texts[1]).toBe(t.blockers.fight_result_unknown);
    expect(texts[2]).toBe('A trade with Bram is still open.');
    expect(texts[3]).toBe(t.blockers.tradeUnknown);
    expect(texts[5]).toContain('not certain whether Ash is part of it');
    expect(texts[5]).toContain('"Ambush"');
    expect(texts[6]).toContain('not certain whether Ash is part of it');
    expect(texts.join()).not.toContain('{');
  });

  it('closes with what the DM ends by hand, otherwise with a neutral sentence', () => {
    const paused: NpcBlocker = { reason: 'fight_paused', refId: FIGHT };
    expect(resolveText([paused], t)).toBe(t.finish.one);
    expect(resolveText([paused, { reason: 'trade', refId: OTHER }], t)).toBe(t.finish.two);
    expect(resolveText([paused, paused, paused], t)).toBe(t.finish.other);
    expect(resolveText([paused, { reason: 'request', refId: null }], t)).toBe(t.settle);
  });

  it('offers the own sheet only for what opening it settles', () => {
    expect(needsSheet([{ reason: 'fight_paused', refId: FIGHT }, { reason: 'trade', refId: OTHER }, { reason: 'fight_unsure', refId: FIGHT }])).toBe(false);
    expect(needsSheet([{ reason: 'fight_paused', refId: FIGHT }, { reason: 'fight_result', refId: OTHER }])).toBe(true);
    expect(needsSheet([{ reason: 'request', refId: null }])).toBe(true);
  });
});
