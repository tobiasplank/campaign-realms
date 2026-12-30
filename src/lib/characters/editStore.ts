/**
 * Browser side of a DM role's edit of a player's character (edits.ts):
 * storing it, and taking it over in the owner's browser. The edit is
 * encrypted like a proposal, for the DM keypair and for the owner, and signed
 * by its author.
 */
import { generateRawAesKey } from '../crypto/aes';
import { bytesToBase64, utf8ToBytes } from '../crypto/encoding';
import { hashSheetPlaintext, sealApprovalSnapshot, sealSection, signApproval, type SectionEnvelope } from '../crypto/characterSections';
import { openProposalPart, ProposalCryptoError, sealProposalPart, unwrapProposalKey, wrapProposalKey } from '../crypto/characterProposals';
import { KeyWrapError } from '../crypto/keyWrap';
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { int, looseObject, nullable, str } from '../api/wire';
import { CharacterApiError, fetchOwnCharacter, openOwnSection, recordRevision, request, type SectionHandle } from './client';
import { applyEdit, editConflicts, editPayload, isProven, openParts, parseCharacterEdit, proveEdit, sectionChanged, type CharacterEdit, type EditableSections, type EditKeys, type EditPart, type ProvenEdit } from './edits';
import { isPutOff } from './editLater';
import { editResponseWire, type EditRef, type EditResponse, type EditWrite, type StoredEdit } from './editWire';
import type { CharacterRecord } from './wire';

const url = (campaignId: string, characterId: string) => `/api/campaigns/${campaignId}/character-edits?character=${characterId}`;

export const fetchEdit = (campaignId: string, characterId: string): Promise<EditResponse> => request(url(campaignId, characterId), {}, editResponseWire);

/** The bytes a section is stored as, which the approval's hash covers */
const plaintextOf = (value: unknown): Uint8Array => utf8ToBytes(JSON.stringify(value));

/** Nothing but a new edit helps: signature, encryption or format are wrong. Everything else passes, such as a lost connection */
const neverOpens = (err: unknown): boolean => err instanceof ProposalCryptoError || err instanceof KeyWrapError || (err instanceof CharacterApiError && err.message === 'damaged');

async function openEdit(stored: StoredEdit, ctx: { characterId: string; campaignId: string }, key: Uint8Array): Promise<ProvenEdit> {
  // The server names them with every edit; without them nothing is known about this one
  if (!stored.author.signingKeys) throw new CharacterApiError(500, 'author-keys-missing');
  const edit = parseCharacterEdit(await openProposalPart(key, ctx, 'edit', stored.revision, stored.part, stored.author.signingKeys));
  if (!edit) throw new CharacterApiError(422, 'damaged');
  return edit;
}

/**
 * DM roles: the edit that still waits; null when nobody can go on from it: it
 * was made for a former DM key, or before the character was encrypted anew
 */
export async function openEditAsDm(stored: StoredEdit, ctx: { characterId: string; campaignId: string }, keys: CampaignKeys, sectionKeys: EditKeys): Promise<CharacterEdit | null> {
  if (!keys.dmKeypair || keys.keys.dm?.version !== stored.dmKeyVersion) return null;
  try {
    const opened = await openEdit(stored, ctx, await unwrapProposalKey(stored.dmWrappedKey, ctx, 'dm', stored.dmKeyVersion, keys.dmKeypair.privateKeys));
    return (await isProven(ctx.characterId, opened, sectionKeys)) ? opened.edit : null;
  } catch (err) {
    if (!neverOpens(err)) throw err;
    console.error('[characters] Opening the waiting edit failed:', err);
    return null;
  }
}

/** The server may have done it although no answer came */
const answerLost = (err: unknown): boolean => !(err instanceof CharacterApiError) || err.status >= 500;

/**
 * Sends a write; when its answer got lost, `arrived` looks whether it was
 * done. `unsure` when that can't be found out either.
 */
async function sendOnce<T>(send: () => Promise<T>, arrived: () => Promise<boolean>): Promise<T | 'arrived'> {
  try {
    return await send();
  } catch (err) {
    if (!answerLost(err)) throw err;
    const done = await arrived().catch(() => {
      throw new CharacterApiError(500, 'unsure');
    });
    if (!done) throw err;
    return 'arrived';
  }
}

/** Nobody knows whether the write was done */
export const isUnsure = (err: unknown): boolean => err instanceof CharacterApiError && err.message === 'unsure';

const isSame = (a: EditRef | null, b: EditRef): boolean => a?.id === b.id && a.revision === b.revision;
const refOf = ({ id, revision }: EditRef): EditRef => ({ id, revision });

/** DM roles: stores the edit in place of `response.edit`; answers the log entry it wrote */
export async function saveEdit(
  { response, character, keys, identity, edit, current }: { response: EditResponse; character: { id: string; campaignId: string; ruleset: string }; keys: CampaignKeys; identity: Identity; edit: CharacterEdit; current: { sections: EditableSections; sheetRevision: number; keys: EditKeys } },
): Promise<string | null> {
  const dm = keys.keys.dm;
  if (!dm || !keys.dmKeypair || !response.owner.publicKeys) throw new CharacterApiError(500, 'keys-missing');
  const ctx = { characterId: character.id, campaignId: character.campaignId };
  const key = generateRawAesKey();
  const former = response.edit && refOf(response.edit);
  const next = applyEdit(current.sections, edit);
  let approval: EditWrite['approval'] = null;
  if (sectionChanged(current.sections.sheet, next.sheet)) {
    const sheetHash = await hashSheetPlaintext(plaintextOf(next.sheet));
    const sheetRevision = current.sheetRevision + 1;
    const signature = signApproval({ ...ctx, revision: sheetRevision, ruleset: character.ruleset, sheetHash }, identity.signingKeys);
    approval = { revision: sheetRevision, sheetHash: bytesToBase64(sheetHash), signature: bytesToBase64(signature) };
  }
  const payload = editPayload(await proveEdit(character.id, edit, current.keys));
  const body: EditWrite = {
    characterId: character.id,
    former,
    dmKeyVersion: dm.version,
    ...(await wrapProposalKey(key, ctx, dm.version, keys.dmKeypair.publicKeys, response.owner.publicKeys)),
    part: await sealProposalPart(key, ctx, 'edit', (former?.revision ?? 0) + 1, payload, identity.signingKeys),
    approval,
  };
  const sent = await sendOnce(
    () => request(`/api/campaigns/${character.campaignId}/character-edits`, { method: 'PUT', body: JSON.stringify(body) }, looseObject({ revision: int, logId: nullable(str) })),
    async () => (await fetchEdit(character.campaignId, character.id)).edit?.part.ciphertext === body.part.ciphertext,
  );
  return sent === 'arrived' ? null : sent.logId;
}

/** DM roles take back an edit that still waits */
export async function withdrawEdit(campaignId: string, characterId: string, edit: EditRef): Promise<void> {
  await sendOnce(
    () => request(`${url(campaignId, characterId)}&edit=${edit.id}&revision=${edit.revision}`, { method: 'DELETE' }),
    async () => !isSame((await fetchEdit(campaignId, characterId)).edit, edit),
  );
}

// ---------------------------------------------------------------------------
// The owner's browser takes the edit over
// ---------------------------------------------------------------------------

/** What the owner decided about one edit; it counts for no other one */
export interface EditDecision {
  edit: EditRef;
  /** The parts the owner was asked about */
  parts?: readonly EditPart[];
  /** Those of `parts` where their own version stays; the others are taken over */
  keep?: readonly EditPart[];
  /** Go on without a checkpoint */
  unkept?: boolean;
}

export type EditQuestion = { edit: EditRef; author: string } & (
  | {
      /** `conflict`: the owner changed the same parts since. `unproven`: the character was encrypted anew since, so nothing is taken over unseen */
      question: 'conflict' | 'unproven';
      parts: EditPart[];
      mine: EditableSections;
      theirs: EditableSections;
    }
  /** No checkpoint fits */
  | { question: 'storage' }
  /** It can't be opened, and never will */
  | { question: 'unreadable' }
);

export type EditOutcome =
  /** Can't be taken over now: the character left the campaign or changed hands */
  | { kind: 'none' }
  /** The owner put it off in this tab */
  | { kind: 'later'; author: string }
  /** Nothing waits any more: another tab took it over, or its author took it back */
  | { kind: 'gone' }
  /** `parts`: what reads differently now. `kept`: without the parts where the owner's own version stays */
  | { kind: 'taken'; author: string; kept: boolean; parts: EditPart[] }
  /** The owner's version stays, nothing else was in it */
  | { kind: 'declined' }
  | ({ kind: 'ask' } & EditQuestion);

async function openSections(record: CharacterRecord, identity: Identity): Promise<{ sections: EditableSections; handles: Record<'card' | 'sheet', SectionHandle> & { story: SectionHandle | null } }> {
  const [card, sheet, story] = await Promise.all([
    openOwnSection(record.id, 'card', record.sections.card, identity),
    openOwnSection(record.id, 'sheet', record.sections.sheet, identity),
    openOwnSection(record.id, 'story', record.sections.story, identity),
  ]);
  if (!card.ok || !sheet.ok || (!story.ok && story.reason !== 'missing')) throw new CharacterApiError(500, 'damaged');
  return { sections: { card: card.value, sheet: sheet.value, story: story.ok ? story.value : null }, handles: { card: card.handle, sheet: sheet.handle, story: story.ok ? story.handle : null } };
}

/** Ends the edit; `arrived` finds out whether it happened when the answer is lost */
const settle = (characterId: string, edit: EditRef, body: object, arrived: () => Promise<boolean>) =>
  sendOnce(() => request(`/api/characters/${characterId}/edit`, { method: 'POST', body: JSON.stringify({ edit: refOf(edit), ...body }) }, looseObject({})), arrived);

/** The owner keeps their character as it is; the edit is gone */
export async function declineEdit(characterId: string, campaignId: string, edit: EditRef): Promise<void> {
  await settle(characterId, edit, { sections: null }, async () => !isSame((await fetchEdit(campaignId, characterId)).edit, edit));
}

async function takeOver(characterId: string, campaignId: string, identity: Identity, decided: EditDecision | null): Promise<EditOutcome> {
  const { edit: stored } = await fetchEdit(campaignId, characterId);
  if (!stored) return { kind: 'gone' };
  const author = stored.author.name;
  if (isPutOff(characterId, stored)) return { kind: 'later', author };
  const ref = refOf(stored);
  // An answer counts only for the edit that was shown
  const decision = decided && isSame(decided.edit, stored) ? decided : null;
  const ctx = { characterId, campaignId };
  let opened: ProvenEdit;
  try {
    opened = await openEdit(stored, ctx, await unwrapProposalKey(stored.ownerWrappedKey, ctx, 'owner', stored.dmKeyVersion, identity.privateKeys));
  } catch (err) {
    if (!neverOpens(err)) throw err;
    console.error('[characters] Opening the edit of a DM role failed:', err);
    return { kind: 'ask', question: 'unreadable', author, edit: ref };
  }
  const { edit } = opened;
  const record = await fetchOwnCharacter(characterId);
  if (!record || record.campaignId !== campaignId || record.rekeyRequired) return { kind: 'none' };
  const { sections: current, handles } = await openSections(record, identity);
  const proven = await isProven(characterId, opened, { sheet: handles.sheet.key, story: handles.story?.key ?? null });
  const parts = proven ? await editConflicts(characterId, current, edit) : openParts(current, edit);
  if (parts.some((part) => !decision?.keep || !decision.parts?.includes(part))) {
    return { kind: 'ask', question: proven ? 'conflict' : 'unproven', author, edit: ref, parts, mine: current, theirs: applyEdit(current, edit) };
  }
  const keep = parts.filter((part) => decision?.keep?.includes(part));
  const kept = keep.length > 0;
  const changed = openParts(current, edit).filter((part) => !keep.includes(part));
  const next = applyEdit(current, edit, keep);

  const sections: { section: 'sheet' | 'card' | 'story'; envelope: SectionEnvelope }[] = [];
  for (const section of ['sheet', 'card', 'story'] as const) {
    const handle = handles[section];
    if (!handle || !next[section] || !sectionChanged(current[section], next[section])) continue;
    const at = { characterId, section, keyVersion: handle.keyVersion, revision: handle.revision + 1 };
    sections.push({ section, envelope: await sealSection(handle.key, at, next[section], identity.signingKeys) });
  }
  if (kept && sections.length === 0) {
    await declineEdit(characterId, campaignId, ref);
    return { kind: 'declined' };
  }
  // The author's approval counts only for exactly the sheet they saw
  const { approval } = stored;
  const plaintext = plaintextOf(next.sheet);
  const approves = approval !== null && approval.revision === handles.sheet.revision + 1 && bytesToBase64(await hashSheetPlaintext(plaintext)) === approval.sheetHash;
  const snapshot = approves ? await sealApprovalSnapshot(handles.sheet.key, { ...ctx, keyVersion: handles.sheet.keyVersion, revision: approval.revision }, plaintext) : null;
  /** The new sections stand; without any the edit is only gone */
  const arrived = async () => {
    if (isSame((await fetchEdit(campaignId, characterId)).edit, ref)) return false;
    const now = sections.length > 0 ? await fetchOwnCharacter(characterId) : null;
    return sections.every(({ section, envelope }) => now?.sections[section]?.envelope.ct === envelope.ct);
  };
  try {
    await settle(characterId, ref, { sections, ...(snapshot ? { snapshot } : {}), ...(decision?.unkept ? { unkept: true } : {}) }, arrived);
  } catch (err) {
    if (err instanceof CharacterApiError && err.status === 413 && !decision?.unkept) return { kind: 'ask', question: 'storage', author, edit: ref };
    // Another device of the owner was faster; the browser's own tabs wait for each other
    if (err instanceof CharacterApiError && err.status === 409 && !isSame((await fetchEdit(campaignId, characterId)).edit, ref)) return { kind: 'gone' };
    throw err;
  }
  for (const { section, envelope } of sections) recordRevision(characterId, section, envelope.revision);
  return { kind: 'taken', author, kept, parts: changed };
}

/** One tab at a time; the other one then finds nothing left to do */
export function takeOverEdit(characterId: string, campaignId: string, identity: Identity, decision: EditDecision | null = null): Promise<EditOutcome> {
  const run = () => takeOver(characterId, campaignId, identity, decision);
  return 'locks' in navigator ? navigator.locks.request(`realm-character-edit-${characterId}`, run) : run();
}

const editingLock = (characterId: string) => `realm-character-editing-${characterId}`;

/** The owner edits the character on this page: until the answer is called, changes of DM roles wait in every tab (`takeOverWhenFree`) */
export function holdEditing(characterId: string): () => void {
  if (!('locks' in navigator)) return () => undefined;
  const waiting = new AbortController();
  let release: (() => void) | null = null;
  navigator.locks
    .request(editingLock(characterId), { mode: 'shared', signal: waiting.signal }, () => new Promise<void>((resolve) => (release = resolve)))
    .catch(() => undefined);
  return () => {
    waiting.abort();
    release?.();
  };
}

/** Unasked and in the background: waits while a tab of the browser edits the character, or its sections would change under what is typed there */
export function takeOverWhenFree(characterId: string, campaignId: string, identity: Identity): Promise<EditOutcome> {
  const run = () => takeOverEdit(characterId, campaignId, identity);
  return 'locks' in navigator ? navigator.locks.request(editingLock(characterId), run) : run();
}
