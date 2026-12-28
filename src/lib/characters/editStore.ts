/**
 * Browser side of a DM role's edit of a player's character (edits.ts):
 * storing it, and taking it over in the owner's browser. The edit is
 * encrypted like a proposal, for the DM keypair and for the owner, and signed
 * by its author.
 */
import { generateRawAesKey } from '../crypto/aes';
import { bytesToBase64, utf8ToBytes } from '../crypto/encoding';
import { hashSheetPlaintext, sealApprovalSnapshot, sealSection, signApproval } from '../crypto/characterSections';
import { openProposalPart, sealProposalPart, unwrapProposalKey, wrapProposalKey } from '../crypto/characterProposals';
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { int, looseObject, nullable, str } from '../api/wire';
import { CharacterApiError, fetchOwnCharacter, openOwnSection, recordRevision, request, type SectionHandle } from './client';
import { applyEdit, editConflicts, parseCharacterEdit, sectionChanged, type CharacterEdit, type EditableSections, type EditPart } from './edits';
import { editResponseWire, type EditResponse, type EditWrite, type StoredEdit } from './editWire';
import type { CharacterRecord } from './wire';

const url = (campaignId: string, characterId: string) => `/api/campaigns/${campaignId}/character-edits?character=${characterId}`;

export const fetchEdit = (campaignId: string, characterId: string): Promise<EditResponse> => request(url(campaignId, characterId), {}, editResponseWire);

/** The bytes a section is stored as, which the approval's hash covers */
const plaintextOf = (value: unknown): Uint8Array => utf8ToBytes(JSON.stringify(value));

async function openEdit(stored: StoredEdit, ctx: { characterId: string; campaignId: string }, key: Uint8Array): Promise<CharacterEdit> {
  if (!stored.author.signingKeys) throw new CharacterApiError(422, 'damaged');
  const edit = parseCharacterEdit(await openProposalPart(key, ctx, 'edit', stored.revision, stored.part, stored.author.signingKeys));
  if (!edit) throw new CharacterApiError(422, 'damaged');
  return edit;
}

/** DM roles: the edit that still waits; null when it was made for a former DM key and can't be read any more */
export async function openEditAsDm(stored: StoredEdit, ctx: { characterId: string; campaignId: string }, keys: CampaignKeys): Promise<CharacterEdit | null> {
  if (!keys.dmKeypair || keys.keys.dm?.version !== stored.dmKeyVersion) return null;
  try {
    return await openEdit(stored, ctx, await unwrapProposalKey(stored.dmWrappedKey, ctx, 'dm', stored.dmKeyVersion, keys.dmKeypair.privateKeys));
  } catch (err) {
    console.error('[characters] Opening the waiting edit failed:', err);
    return null;
  }
}

/** DM roles: stores the edit in place of `response.edit`; answers the log entry it wrote */
export async function saveEdit(
  { response, character, keys, identity, edit, current }: { response: EditResponse; character: { id: string; campaignId: string; ruleset: string }; keys: CampaignKeys; identity: Identity; edit: CharacterEdit; current: { sections: EditableSections; sheetRevision: number } },
): Promise<string | null> {
  const dm = keys.keys.dm;
  if (!dm || !keys.dmKeypair || !response.owner.publicKeys) throw new CharacterApiError(500, 'keys-missing');
  const ctx = { characterId: character.id, campaignId: character.campaignId };
  const key = generateRawAesKey();
  const revision = response.edit?.revision ?? 0;
  const next = applyEdit(current.sections, edit);
  let approval: EditWrite['approval'] = null;
  if (sectionChanged(current.sections.sheet, next.sheet)) {
    const sheetHash = await hashSheetPlaintext(plaintextOf(next.sheet));
    const sheetRevision = current.sheetRevision + 1;
    const signature = signApproval({ ...ctx, revision: sheetRevision, ruleset: character.ruleset, sheetHash }, identity.signingKeys);
    approval = { revision: sheetRevision, sheetHash: bytesToBase64(sheetHash), signature: bytesToBase64(signature) };
  }
  const body: EditWrite = {
    characterId: character.id,
    revision,
    dmKeyVersion: dm.version,
    ...(await wrapProposalKey(key, ctx, dm.version, keys.dmKeypair.publicKeys, response.owner.publicKeys)),
    part: await sealProposalPart(key, ctx, 'edit', revision + 1, edit, identity.signingKeys),
    approval,
  };
  const { logId } = await request(`/api/campaigns/${character.campaignId}/character-edits`, { method: 'PUT', body: JSON.stringify(body) }, looseObject({ revision: int, logId: nullable(str) }));
  return logId;
}

/** DM roles take back an edit that still waits */
export async function withdrawEdit(campaignId: string, characterId: string, revision: number): Promise<void> {
  await request(`${url(campaignId, characterId)}&revision=${revision}`, { method: 'DELETE' });
}

// ---------------------------------------------------------------------------
// The owner's browser takes the edit over
// ---------------------------------------------------------------------------

/** What the owner decides: `mine` keeps the parts they changed themselves, `unkept` goes on without a checkpoint */
export interface EditDecision {
  conflicts?: 'theirs' | 'mine';
  unkept?: boolean;
}

export type EditOutcome =
  /** Can't be taken over now: the character left the campaign or changed hands */
  | { kind: 'none' }
  /** Nothing waits any more: another tab took it over, or its author took it back */
  | { kind: 'gone' }
  | { kind: 'taken'; author: string }
  /** The owner changed the same parts since, or no checkpoint fits: they decide */
  | { kind: 'ask'; question: 'conflict' | 'storage'; author: string; parts: EditPart[]; revision: number }
  /** It can't be opened, and never will */
  | { kind: 'unreadable'; author: string; revision: number };

async function openSections(record: CharacterRecord, identity: Identity): Promise<{ sections: EditableSections; handles: Record<'card' | 'sheet', SectionHandle> & { story: SectionHandle | null } }> {
  const [card, sheet, story] = await Promise.all([
    openOwnSection(record.id, 'card', record.sections.card, identity),
    openOwnSection(record.id, 'sheet', record.sections.sheet, identity),
    openOwnSection(record.id, 'story', record.sections.story, identity),
  ]);
  if (!card.ok || !sheet.ok || (!story.ok && story.reason !== 'missing')) throw new CharacterApiError(500, 'damaged');
  return { sections: { card: card.value, sheet: sheet.value, story: story.ok ? story.value : null }, handles: { card: card.handle, sheet: sheet.handle, story: story.ok ? story.handle : null } };
}

const settle = (characterId: string, body: object) => request(`/api/characters/${characterId}/edit`, { method: 'POST', body: JSON.stringify(body) }, looseObject({}));

/** The owner keeps their character as it is; the edit is gone */
export const declineEdit = (characterId: string, revision: number): Promise<unknown> => settle(characterId, { revision, sections: null });

async function takeOver(characterId: string, campaignId: string, identity: Identity, decision: EditDecision): Promise<EditOutcome> {
  const { edit: stored } = await fetchEdit(campaignId, characterId);
  if (!stored) return { kind: 'gone' };
  const author = stored.author.name;
  const ctx = { characterId, campaignId };
  let edit: CharacterEdit;
  try {
    edit = await openEdit(stored, ctx, await unwrapProposalKey(stored.ownerWrappedKey, ctx, 'owner', stored.dmKeyVersion, identity.privateKeys));
  } catch (err) {
    console.error('[characters] Opening the edit of a DM role failed:', err);
    return { kind: 'unreadable', author, revision: stored.revision };
  }
  const record = await fetchOwnCharacter(characterId);
  if (!record || record.campaignId !== campaignId || record.rekeyRequired) return { kind: 'none' };
  const { sections: current, handles } = await openSections(record, identity);
  const conflicts = await editConflicts(characterId, current, edit);
  if (conflicts.length > 0 && !decision.conflicts) return { kind: 'ask', question: 'conflict', author, parts: conflicts, revision: stored.revision };
  const next = applyEdit(current, edit, decision.conflicts === 'mine' ? conflicts : []);

  const sections = [];
  for (const section of ['sheet', 'card', 'story'] as const) {
    const handle = handles[section];
    if (!handle || !next[section] || !sectionChanged(current[section], next[section])) continue;
    const at = { characterId, section, keyVersion: handle.keyVersion, revision: handle.revision + 1 };
    sections.push({ section, envelope: await sealSection(handle.key, at, next[section], identity.signingKeys) });
  }
  // The author's approval counts only for exactly the sheet they saw
  const { approval } = stored;
  const plaintext = plaintextOf(next.sheet);
  const approves = approval !== null && approval.revision === handles.sheet.revision + 1 && bytesToBase64(await hashSheetPlaintext(plaintext)) === approval.sheetHash;
  const snapshot = approves ? await sealApprovalSnapshot(handles.sheet.key, { ...ctx, keyVersion: handles.sheet.keyVersion, revision: approval.revision }, plaintext) : null;
  try {
    await settle(characterId, { revision: stored.revision, sections, ...(snapshot ? { snapshot } : {}), ...(decision.unkept ? { unkept: true } : {}) });
  } catch (err) {
    if (err instanceof CharacterApiError && err.status === 413 && !decision.unkept) return { kind: 'ask', question: 'storage', author, parts: [], revision: stored.revision };
    throw err;
  }
  for (const { section, envelope } of sections) recordRevision(characterId, section, envelope.revision);
  return { kind: 'taken', author };
}

/** One tab at a time; the other one then finds nothing left to do */
export function takeOverEdit(characterId: string, campaignId: string, identity: Identity, decision: EditDecision = {}): Promise<EditOutcome> {
  const run = () => takeOver(characterId, campaignId, identity, decision);
  return 'locks' in navigator ? navigator.locks.request(`realm-character-edit-${characterId}`, run) : run();
}
