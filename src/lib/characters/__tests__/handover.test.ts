import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateRawAesKey } from '../../crypto/aes';
import { sealSection, type CharacterSectionName, type SectionEnvelope } from '../../crypto/characterSections';
import { deriveDmKeypair, generateCampaignKey } from '../../crypto/campaignKeys';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import { wrapKeyForOwner } from '../../crypto/keyWrap';
import type { Identity } from '../../crypto/identity';
import type { CampaignKeys } from '../../campaign/keys';
import { fighterBuild } from '../../rules/srd521/__tests__/fixtures';
import { ownerContext, openOwnSection } from '../client';
import { finishHandover, handOverCharacter } from '../handover';
import type { CharacterRecord } from '../wire';

const CHARACTER = '0193a1b2-0000-7000-8000-00000000c0de';
const CAMPAIGN = '0193a1b2-0000-7000-8000-000000000001';

function identity(userId: string): Identity {
  const hybrid = generateHybridKeypair();
  const signing = generateSigningKeypair();
  const signingKeys = serializeSigningPrivateKeys(signing);
  return {
    userId,
    publicKeys: { ...serializePublicKeys(hybrid), ...serializeSigningPublicKeys(signing) },
    privateKeys: { ...serializePrivateKeys(hybrid), ...signingKeys },
    signingKeys,
  };
}

const dm = identity('0193a1b2-0000-7000-8000-0000000000aa');
const player = identity('0193a1b2-0000-7000-8000-0000000000bb');
const sheet = { version: 1, build: { ...fighterBuild(), level: 3 }, notes: '' };

async function campaignKeys(): Promise<CampaignKeys> {
  const dmKeypair = await deriveDmKeypair(generateCampaignKey(), CAMPAIGN, 1);
  return {
    campaignId: CAMPAIGN,
    keys: { campaign: { key: generateCampaignKey(), version: 1 } },
    dmKeypair,
    state: { versions: { campaign: 1, dm: 1 }, dmPublicKeys: dmKeypair.publicKeys },
  } as unknown as CampaignKeys;
}

/** The DM's own character with a sheet they sealed */
async function dmRecord(): Promise<CharacterRecord> {
  const key = generateRawAesKey();
  const envelope = await sealSection(key, { characterId: CHARACTER, section: 'sheet', keyVersion: 1, revision: 2 }, sheet, dm.signingKeys);
  return {
    id: CHARACTER,
    publicId: 'abcdefghjk',
    status: 'complete',
    keyVersion: 1,
    campaignId: CAMPAIGN,
    rekeyRequired: false,
    ruleset: 'srd-5.2.1',
    updatedAt: '2026-12-14T12:00:00Z',
    sections: { sheet: { envelope, wrappedKey: await wrapKeyForOwner(key, ownerContext(CHARACTER, 'sheet', 1, dm), dm.publicKeys) } },
    shares: [{ section: 'sheet', recipientKind: 'campaign_gm' }],
  };
}

/** Records the JSON bodies the client sends and answers like the API */
function stubApi(kept?: boolean) {
  const bodies = new Map<string, Record<string, unknown>>();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (init.body) bodies.set(url, JSON.parse(String(init.body)));
    const body = url.includes('/inventory') ? { success: true, entries: [], authors: {}, owners: {}, members: {} } : { success: true, kept };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  return bodies;
}

afterEach(() => vi.unstubAllGlobals());

describe('character handover', () => {
  it('lets the new owner open, re-encrypt and re-sign the sections', async () => {
    const bodies = stubApi();
    const keys = await campaignKeys();
    const record = await dmRecord();
    await handOverCharacter(record, dm, keys, { userId: player.userId, publicKeys: player.publicKeys });
    const handover = bodies.get(`/api/characters/${CHARACTER}/handover`) as { to: string; grants: { section: CharacterSectionName; wrappedKey: string }[]; inventory: unknown[] };
    expect(handover.to).toBe(player.userId);
    expect(handover.grants.map((grant) => grant.section)).toEqual(['sheet']);
    expect(handover.inventory).toEqual([]);

    // The server moved the grants: the player reads the DM-signed section only with the DM as signer
    const received: CharacterRecord = {
      ...record,
      rekeyRequired: true,
      handoverFrom: { id: dm.userId, name: 'DM', signingKeys: { ed25519PublicKey: dm.publicKeys.ed25519PublicKey, mldsaPublicKey: dm.publicKeys.mldsaPublicKey } },
      sections: { sheet: { envelope: record.sections.sheet!.envelope, wrappedKey: handover.grants[0].wrappedKey } },
    };
    expect((await openOwnSection(CHARACTER, 'sheet', received.sections.sheet, player, false)).ok).toBe(false);
    expect((await openOwnSection(CHARACTER, 'sheet', received.sections.sheet, player, false, received.handoverFrom!.signingKeys!)).ok).toBe(true);

    expect(await finishHandover(received, player, keys)).toBe(true);
    // A full storage: the takeover stands, the page says that no checkpoint was made
    stubApi(false);
    expect(await finishHandover(received, player, keys)).toBe(false);
    const finished = bodies.get(`/api/characters/${CHARACTER}/handover-finish`) as {
      sections: { section: CharacterSectionName; envelope: SectionEnvelope }[];
      grants: { section: string; recipientKind: string; wrappedKey: string; campaignKeyVersion?: number }[];
    };
    expect(finished.sections[0].envelope.keyVersion).toBe(2);
    expect(finished.sections[0].envelope.revision).toBe(3);
    expect(finished.grants.map((grant) => `${grant.section}:${grant.recipientKind}`).sort()).toEqual(['sheet:campaign_gm', 'sheet:owner']);

    // Afterwards the section is the player's own: signed by them, under the new key version
    const owner = finished.grants.find((grant) => grant.recipientKind === 'owner')!;
    const opened = await openOwnSection(CHARACTER, 'sheet', { envelope: finished.sections[0].envelope, wrappedKey: owner.wrappedKey }, player, false);
    expect(opened.ok && opened.value.build.level).toBe(3);
  });

  it('refuses sections a stranger signed', async () => {
    const bodies = stubApi();
    const keys = await campaignKeys();
    const record = await dmRecord();
    const stranger = identity('0193a1b2-0000-7000-8000-0000000000cc');
    await handOverCharacter(record, dm, keys, { userId: player.userId, publicKeys: player.publicKeys });
    const handover = bodies.get(`/api/characters/${CHARACTER}/handover`) as { grants: { wrappedKey: string }[] };
    const received: CharacterRecord = {
      ...record,
      rekeyRequired: true,
      sections: { sheet: { envelope: record.sections.sheet!.envelope, wrappedKey: handover.grants[0].wrappedKey } },
      handoverFrom: { id: stranger.userId, name: 'X', signingKeys: { ed25519PublicKey: stranger.publicKeys.ed25519PublicKey, mldsaPublicKey: stranger.publicKeys.mldsaPublicKey } },
    };
    await expect(finishHandover(received, player, keys)).rejects.toThrow('damaged');
    expect(bodies.has(`/api/characters/${CHARACTER}/handover-finish`)).toBe(false);
  });
});
