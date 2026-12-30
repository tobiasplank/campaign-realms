/**
 * Storing and taking over a DM role's edit (editStore.ts) with real keys
 * against a small stand-in for the server: what happens when answers get
 * lost, another edit takes the place of the shown one, or keys are missing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateRawAesKey } from '../../crypto/aes';
import { deriveDmKeypair, generateCampaignKey } from '../../crypto/campaignKeys';
import { sealSection, type SectionEnvelope } from '../../crypto/characterSections';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import type { Identity } from '../../crypto/identity';
import { wrapKeyForOwner } from '../../crypto/keyWrap';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import type { CampaignKeys } from '../../campaign/keys';
import { fighterBuild } from '../../rules/srd521/__tests__/fixtures';
import { askAgain, putOffEdit } from '../editLater';
import { declineEdit, fetchEdit, holdEditing, isUnsure, openEditAsDm, saveEdit, takeOverEdit, takeOverWhenFree, withdrawEdit, type EditOutcome } from '../editStore';
import { makeEdit, type EditableSections, type EditKeys } from '../edits';
import type { EditResponse, EditWrite, StoredEdit } from '../editWire';
import type { CharacterRecord } from '../wire';

const CHARACTER = '0193a1b2-0000-7000-8000-00000000c001';
const CAMPAIGN = '0193a1b2-0000-7000-8000-000000000001';
const DM = '0193a1b2-0000-7000-8000-0000000000bb';

/** The rows the server holds, and what its line does to the next write */
const server = vi.hoisted(() => ({
  edit: null as unknown,
  record: null as unknown,
  owner: null as unknown,
  made: 0,
  writes: [] as string[],
  /** `before`: the write never arrives; `after`: only its answer is lost */
  lost: null as 'before' | 'after' | null,
  offline: false,
  full: false,
  /** Another device of the owner takes the edit over just before the next write */
  overtaken: false,
}));

vi.mock('../client', async (original) => {
  const real = await original<typeof import('../client')>();
  const { CharacterApiError } = real;
  const parse = (body: unknown): Record<string, unknown> => JSON.parse(String(body));
  const waiting = () => server.edit as StoredEdit | null;
  const matches = (ref: { id: string; revision: number } | null) => (ref ? waiting()?.id === ref.id && waiting()?.revision === ref.revision : !waiting());
  const write = (path: string, init: RequestInit): unknown => {
    server.writes.push(init.method ?? '');
    if (init.method === 'PUT') {
      const body = parse(init.body) as unknown as EditWrite;
      if (!matches(body.former)) throw new CharacterApiError(409, 'conflict');
      const { characterId: _character, former, ...rest } = body;
      const revision = (former?.revision ?? 0) + 1;
      server.edit = { ...rest, id: former?.id ?? `edit-${++server.made}`, revision, author: { id: DM, name: 'Mira', signingKeys: dmSigning }, updatedAt: '2026-12-29T12:00:00Z' };
      return { revision, logId: 'log' };
    }
    if (server.overtaken) server.edit = null;
    const query = new URLSearchParams(path.split('?')[1]);
    const body = init.method === 'POST' ? (parse(init.body) as unknown as { edit: { id: string; revision: number }; sections: { section: 'sheet'; envelope: SectionEnvelope }[] | null; unkept?: true }) : null;
    if (!matches(body?.edit ?? { id: query.get('edit') ?? '', revision: Number(query.get('revision')) })) throw new CharacterApiError(409, 'conflict');
    if (body?.sections?.length && server.full && !body.unkept) throw new CharacterApiError(413, 'full');
    const { sections } = server.record as CharacterRecord;
    for (const { section, envelope } of body?.sections ?? []) sections[section] = { wrappedKey: sections[section]?.wrappedKey ?? null, envelope };
    server.edit = null;
    return {};
  };
  return {
    ...real,
    recordRevision: () => 'ok',
    fetchOwnCharacter: async () => structuredClone(server.record),
    request: async (path: string, init: RequestInit) => {
      if (server.offline) throw new TypeError('Failed to fetch');
      if (!init.method || init.method === 'GET') return structuredClone({ edit: server.edit, owner: server.owner });
      const { lost } = server;
      if (lost === 'before') throw new TypeError('Failed to fetch');
      const answer = write(path, init);
      if (lost === 'after') throw new TypeError('Failed to fetch');
      return answer;
    },
  };
});

const dmPair = generateSigningKeypair();
const dmSigning = serializeSigningPublicKeys(dmPair);
const ownerPair = generateHybridKeypair();
const ownerSigning = generateSigningKeypair();
const owner: Identity = {
  userId: '0193a1b2-0000-7000-8000-0000000000aa',
  publicKeys: { ...serializePublicKeys(ownerPair), ...serializeSigningPublicKeys(ownerSigning) },
  privateKeys: serializePrivateKeys(ownerPair),
  signingKeys: serializeSigningPrivateKeys(ownerSigning),
};
// Saving takes only the signing keys of the DM
const dm: Identity = { ...owner, userId: DM, publicKeys: { ...owner.publicKeys, ...dmSigning }, signingKeys: serializeSigningPrivateKeys(dmPair) };

const keypair = await deriveDmKeypair(generateCampaignKey(), CAMPAIGN, 1);
const campaign = { campaignId: CAMPAIGN, keys: { dm: { version: 1 } }, dmKeypair: keypair } as unknown as CampaignKeys;

const start = (): EditableSections => ({
  card: { version: 1, name: 'Brom', portrait: null, classLabel: 'Fighter 1', speciesLabel: 'Human', level: 1 },
  sheet: { version: 1, build: fighterBuild(), notes: 'Own note.' },
  story: null,
});
let sectionKeys: EditKeys;
let cardKey: Uint8Array;

/** The owner's character as the server holds it, sealed with the keys in use */
async function store(sections: EditableSections, revision: number) {
  const sealed = async (section: 'card' | 'sheet', key: Uint8Array) => {
    const ctx = { characterId: CHARACTER, section, keyVersion: 1 };
    return {
      envelope: await sealSection(key, { ...ctx, revision }, sections[section], owner.signingKeys),
      wrappedKey: await wrapKeyForOwner(key, { ...ctx, recipientKind: 'owner', recipientId: owner.userId }, owner.publicKeys),
    };
  };
  server.record = {
    id: CHARACTER, publicId: 'ABCDEFGHJK', status: 'complete', keyVersion: 1, campaignId: CAMPAIGN, rekeyRequired: false, ruleset: 'srd-5.2.1', updatedAt: '2026-12-29T12:00:00Z', shares: [],
    sections: { card: await sealed('card', cardKey), sheet: await sealed('sheet', sectionKeys.sheet) },
  };
}

/** What the DM sends: `change` made on `from` */
async function save(change: (draft: EditableSections) => void, from = start(), response?: EditResponse) {
  const draft = structuredClone(from);
  change(draft);
  const edit = await makeEdit(CHARACTER, from, from, draft, null);
  if (!edit) throw new Error('nothing changed');
  return saveEdit({
    response: response ?? (await fetchEdit(CAMPAIGN, CHARACTER)),
    character: { id: CHARACTER, campaignId: CAMPAIGN, ruleset: 'srd-5.2.1' },
    keys: campaign,
    identity: dm,
    edit,
    current: { sections: from, sheetRevision: 1, keys: sectionKeys },
  });
}

const notes = (text: string) => (draft: EditableSections) => void (draft.sheet.notes = text);
const take = (decision: Parameters<typeof takeOverEdit>[3] = null) => takeOverEdit(CHARACTER, CAMPAIGN, owner, decision);
const asked = (outcome: EditOutcome) => {
  if (outcome.kind !== 'ask' || !('parts' in outcome)) throw new Error(`not asked: ${outcome.kind}`);
  return outcome;
};

beforeEach(async () => {
  Object.assign(server, { edit: null, writes: [], lost: null, offline: false, full: false, overtaken: false, owner: { id: owner.userId, signingKeys: serializeSigningPublicKeys(ownerSigning), publicKeys: serializePublicKeys(ownerPair) } });
  sectionKeys = { sheet: generateRawAesKey(), story: null };
  cardKey = generateRawAesKey();
  await store(start(), 1);
});

describe('taking an edit over', () => {
  it('takes it over unasked, once', async () => {
    expect(await save(notes('From the DM.'))).toBe('log');
    expect(await take()).toEqual({ kind: 'taken', author: 'Mira', kept: false, parts: ['notes'] });
    expect(await take()).toEqual({ kind: 'gone' });
  });

  it('asks with both versions where the owner changed the same part', async () => {
    await save(notes('From the DM.'));
    await store({ ...start(), sheet: { ...start().sheet, notes: 'Mine.' } }, 2);
    const question = asked(await take());
    expect(question).toMatchObject({ question: 'conflict', parts: ['notes'] });
    expect([question.mine.sheet.notes, question.theirs.sheet.notes]).toEqual(['Mine.', 'From the DM.']);
    expect(await take({ edit: question.edit, parts: question.parts, keep: [] })).toEqual({ kind: 'taken', author: 'Mira', kept: false, parts: ['notes'] });
  });

  it('says so when the own version stays, alone or beside the rest', async () => {
    const mine = { ...start(), sheet: { ...start().sheet, notes: 'Mine.' } };
    await save(notes('From the DM.'));
    await store(mine, 2);
    let question = asked(await take());
    expect(await take({ edit: question.edit, parts: question.parts, keep: question.parts })).toEqual({ kind: 'declined' });
    expect(server.edit).toBeNull();

    await save((draft) => {
      draft.sheet.notes = 'From the DM.';
      draft.card.name = 'Bram';
    });
    question = asked(await take());
    expect(await take({ edit: question.edit, parts: question.parts, keep: question.parts })).toEqual({ kind: 'taken', author: 'Mira', kept: true, parts: ['name'] });
  });

  it('decides every part on its own', async () => {
    await save((draft) => {
      draft.sheet.notes = 'From the DM.';
      draft.card.name = 'Bram';
    });
    await store({ ...start(), sheet: { ...start().sheet, notes: 'Mine.' }, card: { ...start().card, name: 'Own name' } }, 2);
    const question = asked(await take());
    expect(question.parts).toEqual(['notes', 'name']);
    expect(await take({ edit: question.edit, parts: question.parts, keep: ['notes'] })).toEqual({ kind: 'taken', author: 'Mira', kept: true, parts: ['name'] });
  });

  it('counts an answer only for the edit it was given to', async () => {
    await save(notes('First.'));
    await store({ ...start(), sheet: { ...start().sheet, notes: 'Mine.' } }, 2);
    const question = asked(await take());
    await save(notes('Second.'));
    const again = asked(await take({ edit: question.edit, parts: question.parts, keep: [] }));
    expect(again.edit).toEqual({ id: question.edit.id, revision: 2 });
    expect(again.theirs.sheet.notes).toBe('Second.');
  });

  it('asks before it takes over what was made with other keys', async () => {
    await save(notes('From the DM.'));
    sectionKeys = { sheet: generateRawAesKey(), story: null };
    await store(start(), 2);
    expect(asked(await take())).toMatchObject({ question: 'unproven', parts: ['notes'] });
    expect(await openEditAsDm(server.edit as StoredEdit, { characterId: CHARACTER, campaignId: CAMPAIGN }, campaign, sectionKeys)).toBeNull();
  });

  it('leaves an edit alone that was put off, and only that one', async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('window', { sessionStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value), removeItem: (key: string) => kept.delete(key) } });
    await save(notes('First.'));
    putOffEdit(CHARACTER, server.edit as StoredEdit);
    expect(await take()).toEqual({ kind: 'later', author: 'Mira' });
    askAgain(CHARACTER);
    expect((await take()).kind).toBe('taken');
    await save(notes('Second.'));
    putOffEdit(CHARACTER, server.edit as StoredEdit);
    await save(notes('Third.'));
    expect((await take()).kind).toBe('ask');
    vi.unstubAllGlobals();
  });

  it('asks before it goes on without a checkpoint', async () => {
    await save(notes('From the DM.'));
    server.full = true;
    const question = await take();
    expect(question).toMatchObject({ kind: 'ask', question: 'storage' });
    expect(server.edit).not.toBeNull();
    if (question.kind !== 'ask') return;
    expect((await take({ edit: question.edit, unkept: true })).kind).toBe('taken');
  });
});

describe('several pages at once', () => {
  it('leaves it to the device that was faster', async () => {
    await save(notes('From the DM.'));
    server.overtaken = true;
    expect(await take()).toEqual({ kind: 'gone' });
  });

  it('takes it over once in two tabs', async () => {
    await save(notes('From the DM.'));
    const outcomes = await Promise.all([takeOverWhenFree(CHARACTER, CAMPAIGN, owner), takeOverWhenFree(CHARACTER, CAMPAIGN, owner)]);
    expect(outcomes.map(({ kind }) => kind).sort()).toEqual(['gone', 'taken']);
    expect(server.writes.filter((method) => method === 'POST')).toHaveLength(1);
  });

  it('waits while the character is edited in another tab', async () => {
    await save(notes('From the DM.'));
    const done = [holdEditing(CHARACTER), holdEditing(CHARACTER)];
    let outcome: EditOutcome | null = null;
    const taking = takeOverWhenFree(CHARACTER, CAMPAIGN, owner).then((value) => (outcome = value));
    done[0]();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect([outcome, server.edit !== null]).toEqual([null, true]);
    done[1]();
    expect((await taking).kind).toBe('taken');
  });
});

describe('what can not be opened', () => {
  it('is unreadable only for good', async () => {
    await save(notes('From the DM.'));
    const stored = server.edit as StoredEdit;
    server.edit = { ...stored, author: { ...stored.author, signingKeys: null } };
    await expect(take()).rejects.toMatchObject({ status: 500 });
    server.edit = { ...stored, author: { ...stored.author, signingKeys: serializeSigningPublicKeys(ownerSigning) } };
    expect(await take()).toMatchObject({ kind: 'ask', question: 'unreadable' });
  });
});

describe('lost answers', () => {
  it('finds out what was done', async () => {
    server.lost = 'after';
    expect(await save(notes('From the DM.'))).toBeNull();
    expect(await take()).toEqual({ kind: 'taken', author: 'Mira', kept: false, parts: ['notes'] });
    server.lost = null;
    await save(notes('Second.'));
    server.lost = 'after';
    await withdrawEdit(CAMPAIGN, CHARACTER, server.edit as StoredEdit);
    server.lost = null;
    await save(notes('Third.'));
    server.lost = 'after';
    await declineEdit(CHARACTER, CAMPAIGN, server.edit as StoredEdit);
    expect(server.edit).toBeNull();
  });

  it('fails when nothing arrived, and sends nothing twice', async () => {
    server.lost = 'before';
    const failed = await save(notes('From the DM.')).catch((err: unknown) => err);
    expect(failed).toBeInstanceOf(TypeError);
    expect(isUnsure(failed)).toBe(false);
    expect(server.writes).toEqual([]);
  });

  it('says when nobody knows', async () => {
    const response = await fetchEdit(CAMPAIGN, CHARACTER);
    server.offline = true;
    expect(isUnsure(await save(notes('From the DM.'), start(), response).catch((err: unknown) => err))).toBe(true);
  });
});

describe('a DM role who goes on from an edit the player takes over meanwhile', () => {
  it('stores what is new, and the player is not asked about what the DM role saw', async () => {
    const shown = { ...start(), sheet: { ...start().sheet, notes: 'First.' } };
    await save(notes('First.'));
    const seen = await fetchEdit(CAMPAIGN, CHARACTER);
    await take();
    await expect(save((draft) => void (draft.card.name = 'Bram'), shown, seen)).rejects.toMatchObject({ status: 409 });
    await save((draft) => {
      draft.card.name = 'Bram';
      draft.sheet.notes = 'Second.';
    }, shown);
    expect(await take()).toEqual({ kind: 'taken', author: 'Mira', kept: false, parts: ['notes', 'name'] });
  });
});

describe('two DM roles', () => {
  it('never write over an edit they have not seen', async () => {
    await save(notes('First.'));
    const seen = await fetchEdit(CAMPAIGN, CHARACTER);
    await take();
    await save(notes('Second.'));
    expect((server.edit as StoredEdit).revision).toBe(seen.edit?.revision);
    await expect(save(notes('Third.'), start(), seen)).rejects.toMatchObject({ status: 409 });
  });
});
