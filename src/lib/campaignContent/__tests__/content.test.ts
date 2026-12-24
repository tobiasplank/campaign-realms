import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import { base64ToBytes } from '../../crypto/encoding';
import { HYBRID_WRAPPED_BYTES, KeyWrapError, SYMMETRIC_WRAPPED_BYTES } from '../../crypto/keyWrap';
import {
  ContentError,
  contentAad,
  generateContentKey,
  openContent,
  sealContent,
  unwrapContentKey,
  uuidV7,
  wrapContentKey,
  type ContentContext,
  type ContentKeyContext,
} from '../../crypto/campaignContent';
import { PARTY_CONTENT } from '../../campaign/partyKinds';
import { LIBRARY_CONTENT } from '../kinds';
import { emptyRulesetManifest, isLineageId, parseRulesetManifest } from '../payload';
import { parseContentPayload } from '../registry';
import { parseGrantInputs, parseSaveContentBody } from '../wire';

const author = generateSigningKeypair();
const authorPrivate = serializeSigningPrivateKeys(author);
const authorPublic = serializeSigningPublicKeys(author);
const stranger = serializeSigningPublicKeys(generateSigningKeypair());

const CAMPAIGN = '0193a1b2-0000-7000-8000-0000000000c1';
const CONTENT = '0193a1b2-0000-7000-8000-0000000000d1';
const ctx: ContentContext = { campaignId: CAMPAIGN, contentId: CONTENT, kind: 'note', visibility: 'gm', keyVersion: 1, revision: 1 };

const note = { v: 1, lineageId: '0193a1b2-0000-7000-8000-0000000000e1', name: { de: 'Geheimnis' }, body: { de: 'Der Wirt ist ein **Spion**.' } };

describe('content envelope', () => {
  it('round-trips and verifies the author', async () => {
    const key = generateContentKey();
    const envelope = await sealContent(key, ctx, note, authorPrivate);
    expect(base64ToBytes(envelope.ct).length).toBe(1024);
    expect(await openContent(key, ctx, envelope, authorPublic)).toEqual(note);
    await expect(openContent(key, ctx, envelope, stranger)).rejects.toMatchObject({ code: 'signature-invalid' });
  });

  it('is bound to campaign, kind, visibility and counters', async () => {
    const key = generateContentKey();
    const envelope = await sealContent(key, ctx, note, authorPrivate);
    for (const moved of [
      { ...ctx, campaignId: '0193a1b2-0000-7000-8000-0000000000c2' },
      { ...ctx, kind: 'spell' as const },
      { ...ctx, visibility: 'party' as const },
    ]) {
      await expect(openContent(key, moved, envelope, authorPublic)).rejects.toBeInstanceOf(ContentError);
    }
    await expect(openContent(key, { ...ctx, revision: 2 }, envelope, authorPublic)).rejects.toMatchObject({ code: 'context-mismatch' });
  });

  it('keeps the old kind label for commoners so rows sealed as NPCs still open', () => {
    const text = new TextDecoder().decode(contentAad({ ...ctx, kind: 'commoner' }));
    expect(text.split('|')[3]).toBe('npc');
  });
});

describe('content key grants', () => {
  const dm = generateHybridKeypair();
  const keyCtx: ContentKeyContext = { contentId: CONTENT, keyVersion: 1, recipientKind: 'campaign', recipientId: CAMPAIGN };

  it('wraps with the campaign key', async () => {
    const key = generateContentKey();
    const campaignKey = generateContentKey();
    const wrapped = await wrapContentKey(key, keyCtx, { campaignKey });
    expect(base64ToBytes(wrapped).length).toBe(SYMMETRIC_WRAPPED_BYTES);
    expect(await unwrapContentKey(wrapped, keyCtx, { campaignKey })).toEqual(key);
    await expect(unwrapContentKey(wrapped, { ...keyCtx, keyVersion: 2 }, { campaignKey })).rejects.toBeInstanceOf(KeyWrapError);
    await expect(unwrapContentKey(wrapped, { ...keyCtx, contentId: CAMPAIGN }, { campaignKey })).rejects.toBeInstanceOf(KeyWrapError);
  });

  it('wraps for the DM key and members with public keys', async () => {
    const key = generateContentKey();
    const gmCtx: ContentKeyContext = { ...keyCtx, recipientKind: 'campaign_gm' };
    const wrapped = await wrapContentKey(key, gmCtx, { publicKeys: serializePublicKeys(dm) });
    expect(base64ToBytes(wrapped).length).toBe(HYBRID_WRAPPED_BYTES);
    expect(await unwrapContentKey(wrapped, gmCtx, { privateKeys: serializePrivateKeys(dm) })).toEqual(key);
    // A DM grant can't be passed off as a member grant
    await expect(unwrapContentKey(wrapped, { ...gmCtx, recipientKind: 'user' }, { privateKeys: serializePrivateKeys(dm) })).rejects.toBeInstanceOf(KeyWrapError);
    await expect(wrapContentKey(key, gmCtx, { campaignKey: generateContentKey() })).rejects.toBeInstanceOf(KeyWrapError);
  });
});

describe('uuidV7', () => {
  it('is a time-ordered version 7 UUID', () => {
    const first = uuidV7(1_700_000_000_000);
    const second = uuidV7(1_700_000_000_001);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(first < second).toBe(true);
  });
});

describe('payload parsers', () => {
  const spells = JSON.parse(readFileSync(new URL('../../../data/srd/5.2.1/spells.json', import.meta.url), 'utf8'));
  const fireBolt = spells.find((spell: { slug: string }) => spell.slug === 'fire-bolt');

  it('accepts notes and rejects extra fields or mixed languages', () => {
    expect(parseContentPayload(LIBRARY_CONTENT, 'note', note).ok).toBe(true);
    expect(parseContentPayload(LIBRARY_CONTENT, 'note', { ...note, html: '<b>x</b>' }).ok).toBe(false);
    expect(parseContentPayload(LIBRARY_CONTENT, 'note', { ...note, body: { en: 'Spy' } }).ok).toBe(false);
    expect(parseContentPayload(LIBRARY_CONTENT, 'note', { ...note, v: 2 }).ok).toBe(false);
  });

  it('checks homebrew entries with the SRD schema', () => {
    const variant = { v: 1, lineageId: 'srd:spell:fire-bolt', name: fireBolt.name, description: fireBolt.description, data: fireBolt.data };
    expect(parseContentPayload(LIBRARY_CONTENT, 'spell', variant)).toMatchObject({ ok: true });
    const broken = { ...variant, data: { ...fireBolt.data, level: 12 } };
    expect(parseContentPayload(LIBRARY_CONTENT, 'spell', broken).ok).toBe(false);
    // Kind comes from the row: a spell payload is no feat
    expect(parseContentPayload(LIBRARY_CONTENT, 'feat', variant).ok).toBe(false);
  });

  it('checks creatures with the monster stat block schema', () => {
    const monsters = JSON.parse(readFileSync(new URL('../../../data/srd/5.2.1/monsters.json', import.meta.url), 'utf8'));
    const goblin = monsters.find((monster: { slug: string }) => monster.slug === 'goblin-warrior');
    const creature = { v: 1, lineageId: 'srd:monster:goblin-warrior', name: goblin.name, description: goblin.description, data: goblin.data };
    expect(parseContentPayload(LIBRARY_CONTENT, 'creature', creature).ok).toBe(true);
    expect(parseContentPayload(LIBRARY_CONTENT, 'creature', { ...creature, data: { ...goblin.data, challengeRating: 0.3 } }).ok).toBe(false);
    expect(parseContentPayload(LIBRARY_CONTENT, 'item', creature).ok).toBe(false);
  });

  it('checks the two parts of a commoner', () => {
    const lineageId = '0193a1b2-0000-7000-8000-0000000000e2';
    const profile = { v: 1, lineageId, name: { de: 'Wirtin Hanna' }, description: { de: 'Freundlich.' }, data: { part: 'profile', role: { de: 'Wirtin' } } };
    expect(parseContentPayload(LIBRARY_CONTENT, 'commoner', profile).ok).toBe(true);
    // Texts in another language than the name, unknown fields
    expect(parseContentPayload(LIBRARY_CONTENT, 'commoner', { ...profile, data: { part: 'profile', role: { en: 'Innkeeper' } } }).ok).toBe(false);
    expect(parseContentPayload(LIBRARY_CONTENT, 'commoner', { ...profile, data: { part: 'profile', secrets: { de: 'x' } } }).ok).toBe(false);

    const monsters = JSON.parse(readFileSync(new URL('../../../data/srd/5.2.1/monsters.json', import.meta.url), 'utf8'));
    const guard = monsters.find((monster: { slug: string }) => monster.slug === 'guard');
    const german = JSON.parse(JSON.stringify(guard.data), (_key, value) =>
      value && typeof value === 'object' && typeof value.en === 'string' && typeof value.de === 'string' ? { de: value.de } : value,
    );
    const gm = { ...profile, data: { part: 'gm', profile: CONTENT, secrets: { de: 'Spioniert für den Baron.' }, statBlock: german } };
    expect(parseContentPayload(LIBRARY_CONTENT, 'commoner', gm).ok).toBe(true);
    expect(parseContentPayload(LIBRARY_CONTENT, 'commoner', { ...gm, data: { ...gm.data, profile: 'not-an-id' } }).ok).toBe(false);
    expect(parseContentPayload(LIBRARY_CONTENT, 'commoner', { ...gm, data: { ...gm.data, statBlock: { ...german, armorClass: 0 } } }).ok).toBe(false);
  });

  it('parses the ruleset manifest strictly', () => {
    expect(parseRulesetManifest(emptyRulesetManifest()).ok).toBe(true);
    const manifest = {
      ...emptyRulesetManifest(),
      excluded: ['srd:spell:wish', 'srd:spell:wish'],
      overrides: { 'srd:spell:fire-bolt': CONTENT },
      characterOptions: { [CONTENT]: { scope: { parties: [], characters: [CAMPAIGN] }, requiresApproval: true } },
    };
    const parsed = parseRulesetManifest(manifest);
    expect(parsed.ok && parsed.value.excluded).toEqual(['srd:spell:wish']);
    expect(parseRulesetManifest({ ...manifest, overrides: { 'srd:spell:wish': CONTENT } }).ok).toBe(false);
    expect(parseRulesetManifest({ ...manifest, excluded: ['campaign:x'] }).ok).toBe(false);
    expect(parseRulesetManifest({ ...manifest, ruleset: 'srd-5.1' }).ok).toBe(false);
  });

  it('knows lineage ids', () => {
    expect(isLineageId(CONTENT)).toBe(true);
    expect(isLineageId('srd:monster:orc')).toBe(true);
    expect(isLineageId(`campaign:${CONTENT}@1`)).toBe(false);
  });
});

describe('wire checks', () => {
  it('checks grant sizes, versions and duplicates', () => {
    const wrapped = Buffer.alloc(SYMMETRIC_WRAPPED_BYTES).toString('base64');
    const hybrid = Buffer.alloc(HYBRID_WRAPPED_BYTES).toString('base64');
    const campaign = { recipientKind: 'campaign', recipientId: CAMPAIGN, campaignKeyVersion: 1, wrappedKey: wrapped };
    const member = { recipientKind: 'user', recipientId: CONTENT, wrappedKey: hybrid };
    expect(parseGrantInputs([campaign, member])).toHaveLength(2);
    expect(parseGrantInputs([campaign, campaign])).toBeNull();
    expect(parseGrantInputs([{ ...campaign, wrappedKey: hybrid }])).toBeNull();
    expect(parseGrantInputs([{ ...member, campaignKeyVersion: 1 }])).toBeNull();
    expect(parseGrantInputs([{ ...campaign, campaignKeyVersion: undefined }])).toBeNull();
  });

  it('rejects a ruleset that is not visible to the party', async () => {
    const envelope = await sealContent(generateContentKey(), { ...ctx, kind: 'ruleset', visibility: 'party' }, emptyRulesetManifest(), authorPrivate);
    expect(parseSaveContentBody({ kind: 'ruleset', visibility: 'party', envelope, grants: [] })).not.toBeNull();
    expect(parseSaveContentBody({ kind: 'ruleset', visibility: 'gm', envelope, grants: [] })).toBeNull();
    expect(parseSaveContentBody({ kind: 'secret', visibility: 'gm', envelope, grants: [] })).toBeNull();
  });
});

describe('party payload', () => {
  const base = { v: 1, lineageId: '01900000-0000-7000-8000-000000000001', name: { en: 'Night Watch' }, body: { en: '' } };

  it('reads parties without a cast as player character parties', () => {
    const result = parseContentPayload(PARTY_CONTENT, 'party', base);
    expect(result.ok && result.value.kind === 'party' && result.value.payload.cast).toBeUndefined();
  });

  it('keeps an NPC cast and rejects unknown ones', () => {
    const result = parseContentPayload(PARTY_CONTENT, 'party', { ...base, cast: 'npc' });
    expect(result.ok && result.value.kind === 'party' && result.value.payload.cast).toBe('npc');
    expect(parseContentPayload(PARTY_CONTENT, 'party', { ...base, cast: 'monsters' }).ok).toBe(false);
  });

  it('may carry a picture with its visible band, notes never do', () => {
    const picture = { path: '0193a1b2-0000-7000-8000-000000000001/0193a1b2-0000-7000-8000-000000000002.bin', key: `${'A'.repeat(43)}=`, width: 1600, height: 900 };
    const crop = { x: 0, y: 0.2, width: 1, height: 0.5 };
    const result = parseContentPayload(PARTY_CONTENT, 'party', { ...base, picture: { ...picture, crop } });
    expect(result.ok && result.value.kind === 'party' && result.value.payload.picture).toEqual({ ...picture, crop });
    expect(parseContentPayload(PARTY_CONTENT, 'party', { ...base, picture }).ok).toBe(true);
    for (const broken of [{ ...picture, alt: 'x' }, { ...picture, path: '../x.bin' }, { ...picture, crop: { ...crop, width: 2 } }, { ...picture, extra: 1 }, null]) {
      expect(parseContentPayload(PARTY_CONTENT, 'party', { ...base, picture: broken }).ok).toBe(false);
    }
    expect(parseContentPayload(LIBRARY_CONTENT, 'note', { ...base, picture }).ok).toBe(false);
  });

  it('never accepts a cast on notes', () => {
    expect(parseContentPayload(LIBRARY_CONTENT, 'note', { ...base, cast: 'npc' }).ok).toBe(false);
  });
});
