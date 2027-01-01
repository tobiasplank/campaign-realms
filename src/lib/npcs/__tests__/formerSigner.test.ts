/** An NPC stays readable after whoever saved it last may no longer write it, and hiding it still changes its key */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import { generateRawAesKey } from '../../crypto/aes';
import { openSection, sealSection, type CharacterSectionName } from '../../crypto/characterSections';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import type { Identity } from '../../crypto/identity';
import { unwrapKeyForDm, wrapKeyForDm } from '../../crypto/keyWrap';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import { npcCard, setNpcRevealed } from '../saving';
import { openNpcSection, openNpcSectionWith, wrapContext } from '../client';
import type { NpcAction, NpcListResponse, NpcRecord } from '../wire';

const NPC = '0193a1b2-0000-7000-8000-000000000001';
const CAMPAIGN = '0193a1b2-0000-7000-8000-0000000000cc';
const [OWNER, FORMER] = ['0193a1b2-0000-7000-8000-0000000000aa', '0193a1b2-0000-7000-8000-0000000000bb'];

const dm = generateHybridKeypair();
const signing = { [OWNER]: generateSigningKeypair(), [FORMER]: generateSigningKeypair() };
const signers = { [OWNER]: serializeSigningPublicKeys(signing[OWNER]), [FORMER]: serializeSigningPublicKeys(signing[FORMER]) };
const keys = { keys: {}, dmKeypair: { privateKeys: serializePrivateKeys(dm) }, state: { versions: { dm: 1 }, dmPublicKeys: serializePublicKeys(dm) } } as unknown as CampaignKeys;
const owner = { userId: OWNER, signingKeys: serializeSigningPrivateKeys(signing[OWNER]) } as Identity;
/** Only the owner is a DM role now; the former one is a player, or gone */
const list = { records: [], signers, dmIds: [OWNER], memberKeys: {} } as NpcListResponse;

/** An NPC nobody is assigned to, one section of it saved last by the former member */
async function saved(section: CharacterSectionName, value: unknown, revision = 1) {
  const key = generateRawAesKey();
  const envelope = await sealSection(key, { characterId: NPC, section, keyVersion: 1, revision }, value, serializeSigningPrivateKeys(signing[FORMER]));
  const wrappedKey = await wrapKeyForDm(key, wrapContext(NPC, section, 1, 'campaign_gm', CAMPAIGN), serializePublicKeys(dm));
  const record: NpcRecord = {
    ...({} as NpcRecord),
    id: NPC,
    campaignId: CAMPAIGN,
    keyVersion: 1,
    ownerId: OWNER,
    settings: { revealed: true, controllerId: null, canPlay: false, combat: 'none' },
    sections: { [section]: { envelope, signedBy: FORMER, grants: [{ recipientKind: 'campaign_gm', campaignKeyVersion: 1, wrappedKey }] } },
  };
  return { key, record };
}

const asIs = (value: unknown) => value;

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('a section saved last by someone who may no longer write it', () => {
  it('opens after a DM left or lost the role', async () => {
    const { record } = await saved('card', npcCard('Mira', 'Ferrywoman'));
    const opened = await openNpcSection(record, 'card', list, keys, owner);
    expect(opened.ok && opened.value.name).toBe('Mira');
  });

  it('opens after the member lost the right to play it', async () => {
    const { record } = await saved('state', { hp: 3 });
    expect(await openNpcSectionWith(record, 'state', asIs, list, keys, owner)).toMatchObject({ ok: true, value: { hp: 3 } });
  });

  it('stays closed under another name, without a known signer, and at another revision', async () => {
    const { record } = await saved('card', npcCard('Mira', 'Ferrywoman'));
    const stored = record.sections.card!;
    const damaged = { ok: false, reason: 'damaged' };
    const open = (card: typeof stored, answer = list) => openNpcSectionWith({ ...record, sections: { card } }, 'card', asIs, answer, keys, owner);
    expect(await open({ ...stored, signedBy: OWNER })).toEqual(damaged);
    expect(await open({ ...stored, signedBy: null })).toEqual(damaged);
    expect(await open(stored, { ...list, signers: { [OWNER]: signers[OWNER] } })).toEqual(damaged);
    expect(await open({ ...stored, envelope: { ...stored.envelope, revision: 2 } })).toEqual(damaged);
  });
});

it('hiding an NPC of a former DM seals its card with a new key', async () => {
  const sent: NpcAction[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response('{"success":true}', { headers: { 'Content-Type': 'application/json' } });
  });
  const { key, record } = await saved('card', npcCard('Mira', 'Ferrywoman'), 4);
  await setNpcRevealed(record, false, list, keys, owner);

  expect(sent.map(({ action }) => action)).toEqual(['reveal', 'reseal']);
  const reseal = sent[1];
  if (reseal?.action !== 'reseal') throw new Error('not sealed anew');
  expect(reseal.envelope.revision).toBe(5);
  expect(reseal.grants.map(({ recipientKind }) => recipientKind)).toEqual(['campaign_gm']);
  const fresh = await unwrapKeyForDm(reseal.grants[0]!.wrappedKey, wrapContext(NPC, 'card', 1, 'campaign_gm', CAMPAIGN), serializePrivateKeys(dm));
  expect(fresh).not.toEqual(key);
  const context = { characterId: NPC, section: 'card', keyVersion: 1, revision: 5 } as const;
  expect((await openSection(fresh, context, reseal.envelope, signers[OWNER]!)).value).toMatchObject({ name: 'Mira' });
  await expect(openSection(key, context, reseal.envelope, signers[OWNER]!)).rejects.toThrow();
});
