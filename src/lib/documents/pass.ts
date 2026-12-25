/**
 * Passing a document on without a DM role (plan
 * 20261221_plan_next_stage/07, phase 3): giving it to someone, putting it
 * into a party's chest, taking it out, burning it. The browser wraps the
 * keys it has for whoever gets the paper, also while the seal is whole; the
 * server moves all of them in one transaction, or none.
 */
import { buildContentGrants, ContentRequestError, type ContentRecipient } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import type { ContentGrantInput } from '../campaignContent/wire';
import type { CampaignKeys } from '../campaign/keys';
import { generateContentKey, sealContent, unwrapContentKey, uuidV7, wrapContentKey } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { toRecipients } from '../wiki/audience';
import type { WikiRecipients } from '../wiki/store';
import type { PassBody } from './handover';
import { loadDocuments, type OpenDocument } from './index';
import { inChest, isNpc, ownerOf, partyPlayers, stepOf, type DocumentPlacePayload } from './place';
import { requestDropPassages, requestPass } from './seals';

export interface Passing {
  /** Where it is now: the caller's character or the chest they take it from */
  from: string | null;
  /** `c:<character>`, `p:<party>` for its chest, `w:<world entry>` for a person the DM roles play, null burns it */
  to: string | null;
}

/** Who has the document after a step; null while one of them has no key the caller may use */
export function receiversOf(to: string | null, recipients: WikiRecipients): ContentRecipient[] | null {
  // The DM roles read every document anyway: a person of theirs needs no key, and the server can't tell the two apart
  if (to === null || isNpc(to)) return [];
  const id = to.slice(2);
  const users = inChest(to) ? [...partyPlayers(id, recipients)] : [ownerOf(id, recipients) ?? ''];
  const known = toRecipients(users, recipients.publicKeys);
  // The rest of a party gets its keys from the next DM page; a single receiver must have one
  return known.length > 0 ? known : null;
}

/** The two keys of a document: outside and inside, the latter also while it is sealed */
async function keysOf(document: OpenDocument, identity: Identity): Promise<{ key: Uint8Array; keyVersion: number }> {
  if (document.inside.state === 'open') return document.inside.row.handle;
  const { sealedKey } = document;
  if (!sealedKey) throw new Error('document-not-open');
  const { textId, keyVersion, wrappedKey } = sealedKey;
  return { keyVersion, key: await unwrapContentKey(wrappedKey, { contentId: textId, keyVersion, recipientKind: 'user', recipientId: identity.userId }, { privateKeys: identity.privateKeys }) };
}

const wrapFor = (key: Uint8Array, contentId: string, keyVersion: number, receivers: readonly ContentRecipient[]): Promise<ContentGrantInput[]> =>
  Promise.all(
    receivers.map(async ({ userId, publicKeys }) => ({ recipientKind: 'user' as const, recipientId: userId, wrappedKey: await wrapContentKey(key, { contentId, keyVersion, recipientKind: 'user', recipientId: userId }, { publicKeys }) })),
  );

export async function buildPass(campaignId: string, document: OpenDocument, { from, to }: Passing, receivers: ContentRecipient[], keys: CampaignKeys, identity: Identity): Promise<PassBody> {
  const { textId } = document.payload;
  const text = await keysOf(document, identity);
  const placeId = uuidV7();
  const placeKey = generateContentKey();
  const payload: DocumentPlacePayload = { v: 1, documentId: document.id, holder: to, step: stepOf(from, to), from };
  const [envelope, ofDocument, ofText, ofPlace] = await Promise.all([
    sealContent(placeKey, { campaignId, contentId: placeId, kind: 'document_place', visibility: 'selected', keyVersion: 1, revision: 1 }, payload, identity.signingKeys),
    wrapFor(document.handle.key, document.id, document.handle.keyVersion, receivers),
    wrapFor(text.key, textId, text.keyVersion, receivers),
    buildContentGrants(placeKey, placeId, 1, 'selected', keys, receivers),
  ]);
  return {
    documentId: document.id,
    documentKeyVersion: document.handle.keyVersion,
    textId,
    textKeyVersion: text.keyVersion,
    place: { id: placeId, envelope },
    receivers: receivers.map((receiver) => receiver.userId),
    grants: { document: ofDocument, text: ofText, place: ofPlace },
  };
}

/**
 * One step with a document the caller holds. A Dungeon Master's page may just
 * have given it a new key: then, and only then, it is tried once more. When
 * the paper has moved, the server's answer says so.
 */
export async function passDocument(campaignId: string, document: OpenDocument, passing: Passing, recipients: WikiRecipients, keys: CampaignKeys, identity: Identity): Promise<void> {
  const receivers = receiversOf(passing.to, recipients);
  if (!receivers) throw new Error('nobody-to-receive');
  const send = async (current: OpenDocument) => {
    const body = await buildPass(campaignId, current, passing, receivers, keys, identity);
    await saveWithRetry(() => requestPass(campaignId, body));
  };
  try {
    await send(document);
  } catch (err) {
    if (!(err instanceof ContentRequestError) || err.status !== 409) throw err;
    const now = (await loadDocuments(campaignId, keys, identity)).find((entry) => entry.id === document.id);
    if (!now || now.place?.id !== document.place?.id || now.handle.keyVersion + (await keysOf(now, identity)).keyVersion === document.handle.keyVersion + (await keysOf(document, identity)).keyVersion) throw err;
    await send(now);
  }
  // Secret passages never go along: a DM page hands them to whoever may read them. Should
  // this call fail, the same page takes the keys away (`reconcileDocuments`).
  const passages = document.inside.state === 'open' ? document.inside.fragments.map((fragment) => fragment.id) : [];
  if (passages.length > 0 && !receivers.some((receiver) => receiver.userId === identity.userId)) {
    await requestDropPassages(campaignId, passages).catch((err: unknown) => console.error('[documents] Giving up the passages failed:', err));
  }
}
