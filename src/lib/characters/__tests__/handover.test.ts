import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { generateRawAesKey } from '../../crypto/aes';
import { openSection, sealSection, sectionMessage, type CharacterSectionName, type SectionEnvelope } from '../../crypto/characterSections';
import { deriveDmKeypair, generateCampaignKey } from '../../crypto/campaignKeys';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import { encryptPortrait, unwrapKeyForOwner, wrapKeyForOwner } from '../../crypto/keyWrap';
import { bytesToBase64 } from '../../crypto/encoding';
import { hashMessage, sectionRow, signOrigin } from '../../crypto/formerMembers';
import type { Identity } from '../../crypto/identity';
import type { CampaignKeys } from '../../campaign/keys';
import { fighterBuild } from '../../rules/srd521/__tests__/fixtures';
import { ownerContext, openOwnSection } from '../client';
import { finishHandover, handOverCharacter, UnconfirmedHandoverError } from '../handover';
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

  describe('once the account that gave it is gone', () => {
    /** The signature went with the account; the server had found it right */
    async function orphaned(shares: CharacterRecord['shares'], campaignId: string | null = CAMPAIGN): Promise<CharacterRecord> {
      const key = generateRawAesKey();
      const ctx = { characterId: CHARACTER, section: 'sheet' as const, keyVersion: 1, revision: 2 };
      const envelope = await sealSection(key, ctx, sheet, dm.signingKeys);
      return {
        ...(await dmRecord()),
        campaignId,
        rekeyRequired: true,
        handoverFrom: { id: '', name: '', signingKeys: null },
        sections: {
          sheet: {
            envelope: { ...envelope, sig: '' },
            wrappedKey: await wrapKeyForOwner(key, ownerContext(CHARACTER, 'sheet', 1, player), player.publicKeys),
            origin: { state: 'unconfirmed', campaignId: campaignId ?? '', messageHash: await hashMessage(sectionMessage(ctx, envelope)), signature: null, by: null },
          },
        },
        shares,
      };
    }

    it('waits for a DM, and is taken over after that', async () => {
      const bodies = stubApi();
      const keys = await campaignKeys();
      const record = await orphaned([{ section: 'sheet', recipientKind: 'campaign_gm' }]);
      await expect(finishHandover(record, player, { ...keys, dmKeypair: null })).rejects.toMatchObject({ toConfirm: [] });
      // A new owner who is a DM can do it without another one
      const asDm = await finishHandover(record, player, keys).catch((err: unknown) => err);
      expect(asDm).toBeInstanceOf(UnconfirmedHandoverError);
      expect(asDm).toMatchObject({ toConfirm: [{ id: CHARACTER, campaignId: CAMPAIGN, former: { state: 'unconfirmed', seen: record.sections.sheet!.origin!.messageHash } }] });
      expect(bodies.size).toBe(0);

      const stored = record.sections.sheet!;
      const messageHash = stored.origin!.messageHash!;
      const row = { ...sectionRow(CHARACTER, 'sheet', stored.envelope), campaignId: CAMPAIGN };
      const origin = { ...stored.origin!, state: 'vouched' as const, signature: signOrigin(row, 'vouched', messageHash, dm.signingKeys), by: { id: dm.userId, name: 'DM', signingKeys: dm.publicKeys } };
      expect(await finishHandover({ ...record, sections: { sheet: { ...stored, origin } } }, player, keys)).toBe(true);
      expect(bodies.has(`/api/characters/${CHARACTER}/handover-finish`)).toBe(true);
    });

    it('never takes what was changed since the check, or what nobody knows', async () => {
      stubApi();
      const keys = await campaignKeys();
      const record = await orphaned([]);
      const stored = record.sections.sheet!;
      const other = await hashMessage(new Uint8Array([1]));
      await expect(finishHandover({ ...record, sections: { sheet: { ...stored, origin: { ...stored.origin!, messageHash: other } } } }, player, keys)).rejects.toThrow('damaged');
      await expect(finishHandover({ ...record, sections: { sheet: { envelope: stored.envelope, wrappedKey: stored.wrappedKey } } }, player, keys)).rejects.toThrow('damaged');
    });

    it('goes on without its campaign when that ended', async () => {
      const bodies = stubApi();
      expect(await finishHandover(await orphaned([], null), player, null)).toBe(true);
      const sent = bodies.get(`/api/characters/${CHARACTER}/rekey`) as { sections: { envelope: SectionEnvelope }[]; ownerGrants: Record<string, unknown>[] };
      expect(sent.sections[0].envelope).toMatchObject({ keyVersion: 2, revision: 3 });
      expect(Object.keys(sent.ownerGrants[0]).sort()).toEqual(['section', 'wrappedKey']);
    });
  });

  it('takes a character over outside of a campaign when it left that meanwhile', async () => {
    const bodies = stubApi();
    const keys = await campaignKeys();
    const record = await dmRecord();
    await handOverCharacter(record, dm, keys, { userId: player.userId, publicKeys: player.publicKeys });
    const handover = bodies.get(`/api/characters/${CHARACTER}/handover`) as { grants: { wrappedKey: string }[] };
    const received: CharacterRecord = {
      ...record,
      campaignId: null,
      rekeyRequired: true,
      shares: [],
      sections: { sheet: { envelope: record.sections.sheet!.envelope, wrappedKey: handover.grants[0].wrappedKey } },
      handoverFrom: { id: dm.userId, name: 'DM', signingKeys: dm.publicKeys },
    };
    await expect(finishHandover(received, player, keys)).rejects.toThrow('no handover');
    await expect(finishHandover({ ...received, handoverFrom: { id: player.userId, name: 'X', signingKeys: player.publicKeys } }, player, null)).rejects.toThrow('damaged');
    expect(await finishHandover(received, player, null)).toBe(true);
    expect(bodies.has(`/api/characters/${CHARACTER}/handover-finish`)).toBe(false);
    const sent = bodies.get(`/api/characters/${CHARACTER}/rekey`) as { sections: { envelope: SectionEnvelope }[]; ownerGrants: { section: string; wrappedKey: string }[] };
    expect(Object.keys(sent.ownerGrants[0]).sort()).toEqual(['section', 'wrappedKey']);
    const opened = await openOwnSection(CHARACTER, 'sheet', { envelope: sent.sections[0].envelope, wrappedKey: sent.ownerGrants[0].wrappedKey }, player, false);
    expect(opened.ok && opened.value.build.level).toBe(3);
  });

  describe('with a portrait of the former owner', () => {
    const fileKey = generateRawAesKey();
    const card = { version: 1, name: 'Ash', portrait: { path: '0193a1b2-0000-7000-8000-0000000000aa/old.bin', key: bytesToBase64(fileKey), crop: { x: 0, y: 0, width: 0.5, height: 0.5 } }, art: 'species-human', classLabel: 'Fighter', speciesLabel: 'Human', level: 3 };

    async function received(): Promise<CharacterRecord> {
      const key = generateRawAesKey();
      const envelope = await sealSection(key, { characterId: CHARACTER, section: 'card', keyVersion: 1, revision: 1 }, card, dm.signingKeys);
      return {
        ...(await dmRecord()),
        rekeyRequired: true,
        handoverFrom: { id: dm.userId, name: 'DM', signingKeys: { ed25519PublicKey: dm.publicKeys.ed25519PublicKey, mldsaPublicKey: dm.publicKeys.mldsaPublicKey } },
        sections: { card: { envelope, wrappedKey: await wrapKeyForOwner(key, ownerContext(CHARACTER, 'card', 1, player), player.publicKeys) } },
        shares: [],
      };
    }

    /** The stored file answers with `file`, an upload with `upload`; resolves with the card that was sent, or null */
    async function finish(file: () => Response, upload = () => Response.json({ success: true, path: '0193a1b2-0000-7000-8000-0000000000bb/new.bin' })) {
      let sent: { sections: { envelope: SectionEnvelope }[]; grants: { recipientKind: string; wrappedKey: string }[] } | null = null;
      vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
        if (url.endsWith('0193a1b2-0000-7000-8000-0000000000aa/old.bin')) return file();
        if (url.endsWith('/upload')) return upload();
        sent = JSON.parse(String(init.body));
        return Response.json({ success: true });
      });
      const error = await finishHandover(await received(), player, await campaignKeys()).then(() => null, (err: unknown) => err);
      const body = sent as { sections: { envelope: SectionEnvelope }[]; grants: { recipientKind: string; wrappedKey: string }[] } | null;
      if (!body) return { error, card: null };
      const key = await unwrapKeyForOwner(body.grants.find((grant) => grant.recipientKind === 'owner')!.wrappedKey, ownerContext(CHARACTER, 'card', 2, player), player.privateKeys);
      return { error, card: (await openSection(key, { characterId: CHARACTER, section: 'card', keyVersion: 2, revision: 2 }, body.sections[0].envelope, player.publicKeys)).value as typeof card };
    }
    let stored = new Uint8Array();
    beforeAll(async () => {
      stored = new Uint8Array(await encryptPortrait(new Uint8Array([1, 2, 3]), fileKey));
    });
    const file = () => new Response(stored.slice().buffer);

    it('names a copy of the own file, with the chosen part', async () => {
      const { card: sent } = await finish(file);
      expect(sent?.portrait).toMatchObject({ path: '0193a1b2-0000-7000-8000-0000000000bb/new.bin', crop: card.portrait.crop });
      expect(sent?.portrait.key).not.toBe(card.portrait.key);
    });

    it('names none where no copy is possible, never the file of someone else', async () => {
      for (const { error, card: sent } of [
        await finish(() => new Response(null, { status: 404 })),
        await finish(() => new Response(new Uint8Array([9, 9, 9]))),
        await finish(file, () => Response.json({ success: false, error: 'full' }, { status: 413 })),
      ]) {
        expect(error).toBeNull();
        expect(sent).toMatchObject({ name: 'Ash', portrait: null, art: 'species-human' });
      }
    });

    it('stops where the copy may work later, so the handover is finished then', async () => {
      const lost = () => {
        throw new TypeError('Failed to fetch');
      };
      for (const { error, card: sent } of [await finish(() => new Response(null, { status: 500 })), await finish(lost), await finish(file, () => Response.json({ success: false, error: 'slow down' }, { status: 429 }))]) {
        expect(error).toBeInstanceOf(Error);
        expect(sent).toBeNull();
      }
    });
  });
});
