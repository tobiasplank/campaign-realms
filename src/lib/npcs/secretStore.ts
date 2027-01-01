/**
 * Loading and saving what only DM roles note about an NPC, and bringing over
 * what stands in the sheet of a character that became an NPC (plan
 * 20261229_plan_npc_like_characters.md, phase 1).
 *
 * The server can't read the sheet, so a browser of a DM role does it. Until
 * then the database keeps the story from the assigned member
 * (`campaign_npcs.story_checked`). The order is note, sheet, mark: wherever
 * it stops, the text stands in at least one place and the next run goes on.
 */
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import { deletePortrait } from '../characters/client';
import { unreadableRow } from '../campaignContent/unreadable';
import { mayUse } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import type { PortraitRef } from '../rules/srd521/portrait';
import { keyedRowId } from '../crypto/rowId';
import { fetchNpcs, openNpcSection } from './client';
import { confirmNpcStory, deleteNpc, saveNpcSection } from './saving';
import { NPC_CONTENT } from './kinds';
import { emptyCompanionPlay, setCompanionNotes } from '../play/companions';
import { setCompanionPlay, setPlayNotes, setTurnNote, type CharacterPlayState } from '../play/state';
import type { CharacterSheetSection } from '../rules/srd521/parse';
import { withSheetText, type NpcBase, type NpcSecretPayload } from './secret';
import type { NpcListResponse, NpcRecord } from './wire';

interface OpenSecret {
  text: string;
  base?: NpcBase;
  /** Null while nothing is stored */
  row: { handle: ContentHandle; rekey: boolean } | null;
}

/** The same id for every DM role, so of two who create the row at once one is refused */
export const npcSecretRowId = (campaignId: string, npcId: string, dmKey: Uint8Array): Promise<string> => keyedRowId('npc-secret', campaignId, npcId, dmKey);

const sameNpc = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** A row these keys don't open may be the one asked for: that is an error, never an empty note */
async function openSecret(campaignId: string, npcId: string, keys: CampaignKeys, identity: Identity): Promise<OpenSecret> {
  const records = [...(await fetchCampaignContent(campaignId, ['npc_secret']))].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  let locked = false;
  for (const record of records) {
    const opened = await openCampaignContent(NPC_CONTENT, record, keys, identity);
    if (!opened.ok) locked ||= opened.reason === 'no-key';
    else if (sameNpc(opened.value.payload.npcId, npcId)) {
      const { text, base } = opened.value.payload;
      return { text, ...(base ? { base } : {}), row: { handle: opened.handle, rekey: record.rekeyRequired } };
    }
  }
  if (locked) throw new Error('npc-secret-locked');
  return { text: '', row: null };
}

/** The creature the NPC's values were copied from; it counts only beside a sheet with the same `assigned` */
export const loadNpcBase = async (campaignId: string, npcId: string, keys: CampaignKeys, identity: Identity): Promise<NpcBase | null> => (await openSecret(campaignId, npcId, keys, identity)).base ?? null;

export async function loadNpcSecret(campaignId: string, npcId: string, keys: CampaignKeys, identity: Identity): Promise<{ text: string; base: NpcBase | null; handle: ContentHandle | null }> {
  const { text, base, row } = await openSecret(campaignId, npcId, keys, identity);
  return { text, base: base ?? null, handle: row?.handle ?? null };
}

/** Applies a change to the newest note; what the values were copied from stays */
export const changeNpcSecret = (campaignId: string, npcId: string, change: (text: string) => string, keys: CampaignKeys, identity: Identity): Promise<void> =>
  changeSecret(campaignId, npcId, ({ text, base }) => ({ text: change(text), base }), keys, identity);

/** Notes what the NPC's values were copied from, null for values made from nothing; the text stays */
export const saveNpcBase = (campaignId: string, npcId: string, base: NpcBase | null, keys: CampaignKeys, identity: Identity): Promise<void> =>
  changeSecret(campaignId, npcId, ({ text }) => ({ text, base: base ?? undefined }), keys, identity);

/** Notes the state of the creature a DM decided about, so nobody is asked about it again. Values given meanwhile keep their own note */
export const saveTemplatePrint = (campaignId: string, npcId: string, known: NpcBase, print: string, keys: CampaignKeys, identity: Identity): Promise<void> =>
  changeSecret(campaignId, npcId, ({ text, base }) => ({ text, base: base && base.assigned === known.assigned && base.ref === known.ref ? { ...base, print } : base }), keys, identity);

/** Ids of the other NPCs a creature's values were noted for, with the mark of those values */
export async function npcsWithBase(campaignId: string, ref: string, keys: CampaignKeys, identity: Identity): Promise<{ npcId: string; base: NpcBase }[]> {
  const opened = await Promise.all((await fetchCampaignContent(campaignId, ['npc_secret'])).map((record) => openCampaignContent(NPC_CONTENT, record, keys, identity)));
  return opened.flatMap((row) => (row.ok && row.value.payload.base?.ref === ref ? [{ npcId: row.value.payload.npcId, base: row.value.payload.base }] : []));
}

type Held = Pick<NpcSecretPayload, 'text'> & { base: NpcBase | undefined };

/** Again when another DM role saved in between (409) */
async function changeSecret(campaignId: string, npcId: string, change: (held: Held) => Held, keys: CampaignKeys, identity: Identity): Promise<void> {
  const dm = keys.keys.dm;
  if (!dm) throw new Error('keys-missing');
  for (let attempt = 0; ; attempt += 1) {
    const { text, base, row } = await openSecret(campaignId, npcId, keys, identity);
    const next = change({ text, base });
    if (next.text === text && JSON.stringify(next.base) === JSON.stringify(base)) return;
    const save = (at: { previous: ContentHandle; rekey: boolean } | { id: string }) =>
      saveWithRetry(() => saveCampaignContent(NPC_CONTENT, { campaignId, kind: 'npc_secret', visibility: 'gm', payload: { v: 1, npcId, text: next.text, ...(next.base ? { base: next.base } : {}) }, ...at }, keys, identity));
    try {
      if (row) await save({ previous: row.handle, rekey: row.rekey });
      else {
        const id = await npcSecretRowId(campaignId, npcId, dm.key);
        await save({ id }).catch(async (err: unknown) => {
          // A damaged row holds the id: it is written over
          const lost = err instanceof ContentRequestError && err.status === 409 ? await unreadableRow(NPC_CONTENT, campaignId, 'npc_secret', id, keys, identity) : null;
          if (!lost) throw err;
          await save({ previous: lost, rekey: true });
        });
      }
      return;
    } catch (err) {
      if (attempt >= 3 || !(err instanceof ContentRequestError) || err.status !== 409) throw err;
    }
  }
}

/** Another DM role saved a different note since this one was loaded */
export class NpcSecretChanged extends Error {
  override name = 'NpcSecretChanged';
}

/**
 * Stores what a DM typed over the note they had in front of them. When the
 * stored one is another by now, nothing is written. `fromSheet`: a text that
 * still stood in the story and was shown with the note.
 */
export const saveNpcSecret = (campaignId: string, npcId: string, { shown, text, fromSheet = '' }: { shown: string; text: string; fromSheet?: string }, keys: CampaignKeys, identity: Identity): Promise<void> =>
  changeNpcSecret(
    campaignId,
    npcId,
    (stored) => {
      if (stored.trim() === text.trim()) return stored;
      if (![stored, withSheetText(stored, fromSheet)].some((note) => note.trim() === shown.trim())) throw new NpcSecretChanged();
      return text;
    },
    keys,
    identity,
  );

/** One run per NPC and page: its own page and the work in the background may both find it */
const settling = new Map<string, Promise<void>>();

/** What the player noted during play: for themselves, for the next turn and about each companion, whose name stands before it */
function playNotes(state: CharacterPlayState, sheet: CharacterSheetSection | null): string[] {
  const names = new Map([...(sheet?.companions ?? []), ...(state.summons ?? [])].map(({ id, name }) => [id, name.trim()]));
  const companions = Object.entries(state.companions ?? {}).flatMap(([id, { notes }]) => (notes?.trim() ? [names.get(id) ? `${names.get(id)}: ${notes.trim()}` : notes] : []));
  return [state.notes ?? '', state.turnNote ?? '', ...companions];
}

function withoutPlayNotes(state: CharacterPlayState): CharacterPlayState {
  const bare = setTurnNote(setPlayNotes(state, ''), '');
  return Object.entries(state.companions ?? {}).reduce((next, [id, play]) => (play.notes ? setCompanionPlay(next, id, setCompanionNotes({ ...emptyCompanionPlay(), ...play }, '')) : next), bare);
}

async function settle(record: NpcRecord, list: NpcListResponse, keys: CampaignKeys, identity: Identity): Promise<void> {
  const { campaignId, id } = record;
  const story = await openNpcSection(record, 'story', list, keys, identity);
  // Damaged or locked stays unmarked, so the member doesn't get what nobody has looked at
  if (!story.ok && story.reason !== 'missing') throw new Error(`npc-story-${story.reason}`);
  const secrets = story.ok ? story.value.fields.secrets : '';
  // Notes of the player from before: whoever leads the NPC gets sheet and play state, and what they note from now on stays there
  const [sheet, state] = await Promise.all([openNpcSection(record, 'sheet', list, keys, identity), openNpcSection(record, 'state', list, keys, identity)]);
  for (const part of [sheet, state]) if (!part.ok && part.reason === 'locked') throw new Error('npc-notes-locked');
  // Storing signs the whole: what nobody has confirmed stays, and the member gets nothing, until a DM did
  for (const part of [story, sheet, state]) if (part.ok && !mayUse(part)) throw new Error('npc-story-unconfirmed');
  const played = state.ok ? playNotes(state.value, sheet.ok ? sheet.value : null).filter((text) => text.trim()) : [];
  const texts = [secrets, sheet.ok ? sheet.value.notes : '', ...played].filter((text) => text.trim());
  if (texts.length > 0) {
    const { row } = await openSecret(campaignId, id, keys, identity);
    if (row && !mayUse(row.handle)) throw new Error('npc-note-unconfirmed');
    await changeNpcSecret(campaignId, id, (text) => texts.reduce(withSheetText, text), keys, identity);
  }
  if (sheet.ok && sheet.value.notes) await saveNpcSection(campaignId, id, 'sheet', { ...sheet.value, notes: '' }, sheet.handle, keys, identity);
  if (state.ok && played.length > 0) await saveNpcSection(campaignId, id, 'state', withoutPlayNotes(state.value), state.handle, keys, identity);
  if (!story.ok) return confirmNpcStory(campaignId, id, 0);
  let { handle } = story;
  if (secrets) {
    handle = await saveNpcSection(campaignId, id, 'story', { ...story.value, fields: { ...story.value.fields, secrets: '' } }, handle, keys, identity);
  }
  await confirmNpcStory(campaignId, id, handle.revision);
}

/** Moves what stands in the sheet to the note and lets the assigned member read the story */
export function settleNpcStory(record: NpcRecord, list: NpcListResponse, keys: CampaignKeys, identity: Identity): Promise<void> {
  const running = settling.get(record.id);
  if (running) return running;
  const run = settle(record, list, keys, identity).finally(() => settling.delete(record.id));
  settling.set(record.id, run);
  return run;
}

/** Settles the story of one NPC when nobody has looked at it yet; fails when that is not possible */
export async function settleNpc(campaignId: string, npcId: string, keys: CampaignKeys, identity: Identity): Promise<void> {
  const list = await fetchNpcs(campaignId, { uncheckedOnly: true });
  const record = list.records.find((entry) => entry.id === npcId);
  if (record) await settleNpcStory(record, list, keys, identity);
}

/** Every NPC whose story nobody has looked at yet; one that fails doesn't hold up the others */
export async function settleNpcStories(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<void> {
  if (!keys.keys.dm) return;
  const list = await fetchNpcs(campaignId, { uncheckedOnly: true });
  for (const record of list.records) {
    await settleNpcStory(record, list, keys, identity).catch((err: unknown) => console.error('[npc] Checking a story failed:', err instanceof Error ? err.name : 'unknown'));
  }
}

/** The NPCs for the page of one of them, whose story is settled first: afterwards its revision stays while a DM writes */
export async function fetchSettledNpcs(campaignId: string, publicId: string, keys: CampaignKeys, identity: Identity): Promise<NpcListResponse> {
  const [list, unchecked] = await Promise.all([fetchNpcs(campaignId), keys.keys.dm ? fetchNpcs(campaignId, { uncheckedOnly: true }) : null]);
  const record = unchecked?.records.find((entry) => entry.publicId === publicId);
  if (!unchecked || !record) return list;
  await settleNpcStory(record, unchecked, keys, identity).catch((err: unknown) => console.error('[npc] Checking a story failed:', err instanceof Error ? err.name : 'unknown'));
  return fetchNpcs(campaignId);
}

/** Removes the note with its older versions, a damaged one too */
async function removeSecret({ campaignId, id: npcId }: NpcRecord, keys: CampaignKeys, identity: Identity): Promise<void> {
  const damaged = keys.keys.dm && (await npcSecretRowId(campaignId, npcId, keys.keys.dm.key));
  for (const record of await fetchCampaignContent(campaignId, ['npc_secret'])) {
    const opened = await openCampaignContent(NPC_CONTENT, record, keys, identity);
    if (opened.ok ? sameNpc(opened.value.payload.npcId, npcId) : record.id === damaged) await deleteCampaignContent(campaignId, record.id);
  }
}

/** Deletes the NPC, what DM roles noted about it and its picture, unless other places show that too */
export async function deleteNpcWithSecret(record: NpcRecord, keys: CampaignKeys, identity: Identity, portrait: PortraitRef | null = null): Promise<void> {
  await deleteNpc(record);
  if (portrait && !portrait.shared) void deletePortrait(portrait.path);
  // The NPC is gone; a note that stays is read by DM roles only
  await removeSecret(record, keys, identity).catch((err: unknown) => console.error('[npc] Removing the note failed:', err instanceof Error ? err.name : 'unknown'));
}
