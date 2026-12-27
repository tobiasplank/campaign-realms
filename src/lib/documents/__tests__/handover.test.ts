import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What the server got, and what it answers */
const { server } = vi.hoisted(() => ({ server: { sent: [] as unknown[], dropped: [] as string[][], refuse: [] as number[], fresh: [] as unknown[] } }));
vi.mock('../seals', () => ({
  requestPass: async (_campaign: string, body: unknown) => {
    server.sent.push(body);
    const status = server.refuse.shift();
    if (status) throw new ContentRequestError(status, 'moved');
  },
  requestDropPassages: async (_campaign: string, ids: string[]) => void server.dropped.push(ids),
}));
vi.mock('../index', () => ({ loadDocuments: async () => server.fresh }));

import { ContentRequestError } from '../../campaignContent/client';
import { parseSaveContentBody } from '../../campaignContent/wire';
import { generateContentKey, openContent, unwrapContentKey, wrapContentKey } from '../../crypto/campaignContent';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import { generateSigningKeypair, HYBRID_SIGNATURE_BYTES, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import type { WikiRecipients } from '../../wiki/store';
import { parsePaperSteps, parsePassBody, parsePassageIds, toPaperSteps, toPassArgs, type PassBody } from '../handover';
import type { OpenDocument } from '../index';
import { passDocument, receiversOf } from '../pass';
import { belongsTo, memberStep, npcHolder, npcSender, parseDocumentPlace, readableBy, usersBehind, stepOf, type DocumentPlacePayload } from '../place';

const id = (n: number) => `01a2a900-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;
const [CAMPAIGN, DOC, TEXT, MIRA, TAM, NURI, PARTY, U1, U2, PLACE] = Array.from({ length: 10 }, (_, index) => id(index + 1));
const place = (change: object = {}) => ({ v: 1, documentId: DOC, holder: `c:${MIRA}`, step: 'given', from: null, ...change });

describe('places of documents', () => {
  it('reads what fits together and nothing else', () => {
    for (const good of [place(), place({ holder: `p:${PARTY}`, step: 'stored', from: `c:${MIRA}` }), place({ step: 'taken', from: `p:${PARTY}` }), place({ holder: null, step: 'burnt' }), place({ holder: `w:${NURI}` }), place({ from: `w:${NURI}` })]) expect(parseDocumentPlace(good)).toEqual(good);
    for (const bad of [{ v: 2 }, { extra: 1 }, { documentId: 'x' }, { holder: MIRA }, { holder: `x:${MIRA}` }, { holder: null }, { holder: `p:${PARTY}` }, { holder: `w:${NURI}`, step: 'stored' }, { holder: 'w:Sildar' }, { step: 'burnt' }, { step: 'lost' }, { from: 'Mira' }]) {
      expect(parseDocumentPlace(place(bad)), JSON.stringify(bad)).toBeNull();
    }
  });

  it('names a step by where the paper was and goes', () => {
    expect([stepOf(`c:${MIRA}`, `c:${TAM}`), stepOf(`c:${MIRA}`, `p:${PARTY}`), stepOf(`p:${PARTY}`, `c:${MIRA}`), stepOf(`c:${MIRA}`, null), stepOf(null, `c:${MIRA}`)]).toEqual(['given', 'stored', 'taken', 'burnt', 'given']);
  });

  it('believes the server who took a step, and the paper only what fits', () => {
    const people = { characters: [{ characterId: MIRA, ownerId: U1 }, { characterId: TAM, ownerId: U2 }], memberships: [] };
    const at = '2026-12-24T20:10:00.123456+00:00';
    const row = (payload: object) => ({ id: PLACE, payload: place(payload) as DocumentPlacePayload, record: { createdAt: at } });
    const step = { documentId: DOC, by: U1, at, placeId: PLACE };
    expect(memberStep(row({ holder: null, step: 'burnt', from: `c:${MIRA}` }), step, people)).toEqual({ step: 'burnt', by: U1, at, from: `c:${MIRA}`, to: null });
    // Tam's character can't have acted for Mira's player
    expect(memberStep(row({ from: `c:${TAM}` }), step, people)?.from).toBeNull();
    // A Dungeon Master gave it later, or it was never a member's step
    expect(memberStep(row({}), { ...step, at: '2026-12-24T20:11:00Z' }, people)).toBeNull();
    expect(memberStep(row({}), { ...step, placeId: null }, people)).toBeNull();
    expect(memberStep(null, step, people)).toBeNull();
    // A member can't speak for a person of the world, not even with the id of their own character
    expect(memberStep(row({ from: `w:${MIRA}` }), step, people)?.from).toBeNull();
    expect(belongsTo(`w:${MIRA}`, new Set([U1]), people)).toBe(false);
  });

  it('lies with a person of the world only while no player has its key', () => {
    const document = (holder: string, grants: string[], change: object = {}) =>
      ({ record: { visibility: 'selected', grants: grants.map((recipientKind) => ({ recipientKind })) }, place: { id: PLACE, payload: place({ holder, ...change }) as DocumentPlacePayload, record: { creatorId: null } } });
    expect(npcHolder(document(`w:${NURI}`, ['campaign_gm']))).toBe(NURI);
    expect(npcHolder(document(`w:${NURI}`, ['campaign_gm', 'user']))).toBeNull();
    expect(npcHolder(document(`c:${MIRA}`, ['campaign_gm']))).toBeNull();
    expect(npcHolder({ ...document('', []), place: null })).toBeNull();
    // Only a Dungeon Master's row names a sender from the world
    const { place: claimed } = document(`c:${MIRA}`, [], { from: `w:${NURI}` });
    expect(npcSender(claimed)).toBeNull();
    expect(npcSender({ ...claimed, record: { creatorId: U1 } })).toBe(NURI);
    expect(npcSender({ ...document(`c:${MIRA}`, [], { from: `c:${TAM}` }).place, record: { creatorId: U1 } })).toBeNull();
  });

  it('offers only senders all receivers can read about', () => {
    const entry = (name: string, visibility: string, users: string[] = []) => ({ id: name, visibility, record: { grants: users.map((recipientId) => ({ recipientKind: 'user', recipientId })) } });
    const entries = [entry('open', 'party'), entry('hidden', 'gm'), entry('one', 'selected', [U1]), entry('both', 'selected', [U1, U2])];
    expect(readableBy(entries, [U1]).map(({ id: name }) => name)).toEqual(['open', 'one', 'both']);
    expect(readableBy(entries, [U1, U2]).map(({ id: name }) => name)).toEqual(['open', 'both']);
    expect(readableBy(entries, []).map(({ id: name }) => name)).toEqual(['open']);
    const people = { characters: [{ characterId: MIRA, ownerId: U1 }, { characterId: TAM, ownerId: U2 }], memberships: [{ partyId: PARTY, characterId: TAM, status: 'active' as const }] };
    expect([usersBehind(`c:${MIRA}`, people), usersBehind(`p:${PARTY}`, people), usersBehind(`c:${NURI}`, people)]).toEqual([[U1], [U2], []]);
  });
});

function person(userId: string) {
  const kem = generateHybridKeypair();
  const signing = generateSigningKeypair();
  return { userId, publicKeys: serializePublicKeys(kem), privateKeys: serializePrivateKeys(kem), signingKeys: serializeSigningPrivateKeys(signing), signingPublic: serializeSigningPublicKeys(signing) };
}

describe('passing a document on', () => {
  const [mira, tam, dm] = [person(U1), person(U2), person(CAMPAIGN)];
  const identity = mira as unknown as Identity;
  const keys = { campaignId: CAMPAIGN, keys: {}, state: { dmPublicKeys: dm.publicKeys, versions: { campaign: 1, dm: 3 } } } as unknown as CampaignKeys;
  const people = {
    characters: [{ characterId: MIRA, ownerId: U1 }, { characterId: TAM, ownerId: U2 }, { characterId: NURI, ownerId: id(30) }],
    memberships: [MIRA, TAM, NURI].map((characterId) => ({ partyId: PARTY, characterId, status: 'active' })),
    publicKeys: [{ userId: U1, publicKeys: mira.publicKeys }, { userId: U2, publicKeys: tam.publicKeys }],
  } as unknown as WikiRecipients;
  const outer = generateContentKey();
  const inner = generateContentKey();
  const held = (keyVersion = 2, change: object = {}): OpenDocument =>
    ({ id: DOC, payload: { textId: TEXT }, handle: { key: outer, keyVersion }, inside: { state: 'open', row: { handle: { key: inner, keyVersion: 4 } }, fragments: [{ id: id(40) }] }, place: null, sealedKey: null, ...change }) as unknown as OpenDocument;
  const sent = () => server.sent.at(-1) as PassBody;

  beforeEach(() => Object.assign(server, { sent: [], dropped: [], refuse: [], fresh: [] }));

  it('hands both keys and a readable place to the receiver', async () => {
    await passDocument(CAMPAIGN, held(), { from: `c:${MIRA}`, to: `c:${TAM}` }, people, keys, identity);
    const body = sent();
    // The server takes it as the browser sends it
    expect(parsePassBody({ action: 'pass', ...body })).toEqual(body);
    expect(toPassArgs(CAMPAIGN, body)).toMatchObject({ p_receivers: [U2], p_document_key_version: 2, p_text_key_version: 4 });
    expect(toPassArgs(CAMPAIGN, body).p_grants.map((grant) => [grant.contentId, grant.recipientKind])).toEqual([[DOC, 'user'], [TEXT, 'user'], [body.place.id, 'campaign_gm'], [body.place.id, 'user']]);
    const open = (contentId: string, keyVersion: number, wrapped: string) => unwrapContentKey(wrapped, { contentId, keyVersion, recipientKind: 'user', recipientId: U2 }, { privateKeys: tam.privateKeys });
    expect(await open(DOC, 2, body.grants.document[0].wrappedKey)).toEqual(outer);
    expect(await open(TEXT, 4, body.grants.text[0].wrappedKey)).toEqual(inner);
    const placeKey = await open(body.place.id, 1, body.grants.place[1].wrappedKey);
    const context = { campaignId: CAMPAIGN, contentId: body.place.id, kind: 'document_place', visibility: 'selected', keyVersion: 1, revision: 1 } as const;
    expect(parseDocumentPlace(await openContent(placeKey, context, body.place.envelope, mira.signingPublic))).toEqual({ v: 1, documentId: DOC, holder: `c:${TAM}`, step: 'given', from: `c:${MIRA}` });
    // The giver gives up the passages
    expect(server.dropped).toEqual([[id(40)]]);
  });

  it('passes a sealed document on unopened', async () => {
    const wrappedKey = await wrapContentKey(inner, { contentId: TEXT, keyVersion: 7, recipientKind: 'user', recipientId: U1 }, { publicKeys: mira.publicKeys });
    await passDocument(CAMPAIGN, held(2, { inside: { state: 'sealed' }, sealedKey: { textId: TEXT, keyVersion: 7, wrappedKey } }), { from: null, to: `c:${TAM}` }, people, keys, identity);
    expect(sent().textKeyVersion).toBe(7);
    expect(await unwrapContentKey(sent().grants.text[0].wrappedKey, { contentId: TEXT, keyVersion: 7, recipientKind: 'user', recipientId: U2 }, { privateKeys: tam.privateKeys })).toEqual(inner);
    await expect(passDocument(CAMPAIGN, held(2, { inside: { state: 'unreadable' } }), { from: null, to: null }, people, keys, identity)).rejects.toThrow('document-not-open');
  });

  it('gives a chest to everyone in the party with a known key, and burns for nobody', async () => {
    expect(receiversOf(`p:${PARTY}`, people)?.map((entry) => entry.userId)).toEqual([U1, U2]);
    expect(receiversOf(null, people)).toEqual([]);
    expect(receiversOf(`c:${NURI}`, people)).toBeNull();
    await expect(passDocument(CAMPAIGN, held(), { from: null, to: `c:${NURI}` }, people, keys, identity)).rejects.toThrow('nobody-to-receive');
    // The giver is in the party and keeps the passages
    await passDocument(CAMPAIGN, held(), { from: `c:${MIRA}`, to: `p:${PARTY}` }, people, keys, identity);
    expect(server.dropped).toEqual([]);
    await passDocument(CAMPAIGN, held(), { from: `c:${MIRA}`, to: null }, people, keys, identity);
    expect(sent()).toMatchObject({ receivers: [], grants: { document: [], text: [] } });
    // A person of the world: the server sees the same as for a burnt paper
    await passDocument(CAMPAIGN, held(), { from: `c:${MIRA}`, to: `w:${NURI}` }, people, keys, identity);
    expect(sent()).toMatchObject({ receivers: [], grants: { document: [], text: [] } });
    expect(sent().grants.place.map((grant) => grant.recipientKind)).toEqual(['campaign_gm']);
    expect(parsePassBody({ action: 'pass', ...sent() })).toEqual(sent());
  });

  it('tries once more when only the key is new, and stops when someone was faster', async () => {
    const take = () => passDocument(CAMPAIGN, held(), { from: `p:${PARTY}`, to: `c:${MIRA}` }, people, keys, identity);
    Object.assign(server, { refuse: [409], fresh: [held(3)] });
    await take();
    expect((server.sent as PassBody[]).map((body) => body.documentKeyVersion)).toEqual([2, 3]);
    // Gone, moved on, or refused for another reason
    for (const fresh of [[], [held(3, { place: { id: PLACE } })], [held(2)]]) {
      Object.assign(server, { sent: [], refuse: [409], fresh });
      await expect(take()).rejects.toThrow('moved');
      expect(server.sent).toHaveLength(1);
    }
    Object.assign(server, { sent: [], refuse: [409, 409], fresh: [held(3)] });
    await expect(take()).rejects.toThrow('moved');
    expect(server.sent).toHaveLength(2);
  });

  it('refuses malformed steps', async () => {
    await passDocument(CAMPAIGN, held(), { from: null, to: `c:${TAM}` }, people, keys, identity);
    const body = { action: 'pass', ...sent() };
    const { envelope } = body.place;
    for (const bad of [{ extra: 1 }, { documentId: 'x' }, { textKeyVersion: 0 }, { receivers: [U2, U2] }, { receivers: 'all' }, { place: { id: PLACE } }, { place: { id: PLACE, envelope: { ...envelope, revision: 2 } } }, { place: { id: PLACE, envelope: { ...envelope, ct: btoa('x'.repeat(1023)) } } }, { grants: { document: [], text: [] } }, { grants: { ...body.grants, more: [] } }]) {
      expect(parsePassBody({ ...body, ...bad }), Object.keys(bad)[0]).toBeNull();
    }
    expect(parsePassageIds([PLACE])).toEqual([PLACE]);
    for (const bad of [[PLACE, PLACE], ['x'], 'x', Array.from({ length: 201 }, (_, n) => id(n))]) expect(parsePassageIds(bad)).toBeNull();
  });

  it('names what was compared with each paper of a trade', async () => {
    await passDocument(CAMPAIGN, held(), { from: `c:${MIRA}`, to: `c:${TAM}` }, people, keys, identity);
    const paper = { paperId: PLACE, documentRevision: 3, sealed: true, step: sent() };
    expect(parsePaperSteps([paper])).toEqual([paper]);
    expect(toPaperSteps([paper])[0]).toMatchObject({ paperId: PLACE, documentRevision: 3, sealed: true, step: { documentId: DOC } });
    for (const bad of [{ documentRevision: undefined }, { documentRevision: 0 }, { documentRevision: '3' }, { sealed: undefined }, { sealed: 'yes' }, { paperId: 'x' }, { extra: 1 }]) expect(parsePaperSteps([{ ...paper, ...bad }]), JSON.stringify(bad)).toBeNull();
    for (const bad of [[], 'x', Array.from({ length: 11 }, () => paper)]) expect(parsePaperSteps(bad)).toBeNull();
  });
});

describe('saving a document', () => {
  it('names its holders, and nothing else does', () => {
    const body = (kind: string, more: object = {}) => ({ kind, visibility: 'gm', envelope: { v: 1, iv: btoa('i'.repeat(12)), ct: btoa('c'.repeat(1024)), sig: btoa('s'.repeat(HYBRID_SIGNATURE_BYTES)), keyVersion: 1, revision: 2 }, grants: [], ...more });
    expect(parseSaveContentBody(body('quest'))).not.toBeNull();
    expect(parseSaveContentBody(body('document', { holders: [U1], textId: TEXT }))).toMatchObject({ holders: [U1], textId: TEXT });
    expect(parseSaveContentBody(body('document_text', { holders: [] }))).not.toBeNull();
    // Nobody can vouch for its inside: the save says nothing about it
    expect(parseSaveContentBody(body('document', { holders: [] }))).not.toHaveProperty('textId');
    for (const bad of [body('document', { textId: TEXT }), body('document', { holders: [], textId: 'x' }), body('document_text', { holders: [], textId: TEXT }), body('quest', { textId: TEXT }), body('document_text', { holders: ['x'] }), body('quest', { holders: [] })]) expect(parseSaveContentBody(bad)).toBeNull();
  });
});
