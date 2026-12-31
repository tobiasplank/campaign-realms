/**
 * Loading and saving quests (phase Q). A quest is campaign content of kind
 * 'quest' for all members, DM roles or an audience of parties and
 * characters; its hidden objectives and DM notes are a 'quest_secret' row
 * (DM key). Audiences follow party changes through `reconcileQuestAudiences`
 * (`reconcileQuests` for loaded quests), which `AudienceAutomat` runs on the
 * campaign pages of DM roles next to the wiki's.
 */
import { apiFetch } from '../api/request';
import type { Identity } from '../crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { campaignPath } from '../campaign/invites';
import { uuidV7 } from '../crypto/campaignContent';
import { ContentRequestError, deleteCampaignContent, fetchCampaignContent, fetchContentOutline, openCampaignContent, requestContentOutline, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { isBoardPlace } from './boardPlace';
import { QUEST_CONTENT } from './kinds';
import { emptySecret, gatherSecrets, isEmptySecret, joinHidden, linksWorld, mergeQuestLinks, namesHidden, questSecretRowId, splitQuestLinks, storedQuest, withoutShown, type StoredParts } from './links';
import { itemSecretsOf, joinItemSecrets, mergeQuestItems, namesCampaignItem, saysHidden, splitQuestItems, type QuestItemEntry } from './questItems';
import { contentVisibility } from '../world';
import type { OnHiding, VisibilityOf } from '../world/links';
import { keepAiMark } from '../campaignContent/aiMark';
import { saveWithRetry } from '../campaignContent/library';
import { unreadableRow } from '../campaignContent/unreadable';
import type { ContentRecord } from '../campaignContent/wire';
import type { CampaignContentVisibility } from '../../types/database.types';
import { audiencePlan, fetchWikiRecipients, mayHaveAudience, type WikiRecipients } from '../wiki/store';
import { isObject } from '../validate';
import { fetchWire, type ErrorFactory } from '../api/client';
import { arr, looseObject, nullable, obj, raw, str, type Parser } from '../api/wire';
import { loadFragments, saveFragments, deleteFragments, type FragmentDraft, type OpenFragment } from '../textFragments';
import {
  DEFAULT_QUEST_SETTINGS,
  isReleased,
  questVeil,
  parseQuestSecret,
  showsVeil,
  questCategoryOf,
  questEnding,
  questKindOf,
  questLogStatus,
  type PaidPart,
  type QuestObjective,
  type QuestPayload,
  type QuestSecretPayload,
  type QuestSettingsPayload,
  type QuestStatus,
  type QuestVeilPayload,
} from './quest';
import type { GameDate } from '../calendar';

export type QuestVisibility = Extract<CampaignContentVisibility, 'party' | 'gm' | 'selected'>;

interface SecretRow {
  id: string;
  payload: QuestSecretPayload;
  handle: ContentHandle;
}

export interface OpenQuest {
  id: string;
  visibility: CampaignContentVisibility;
  /** With hidden links, for readers who have them (DM roles) */
  payload: QuestPayload;
  /** The links as the quest itself names them */
  stored: StoredParts;
  /** Everything the quest is about, for DM roles with the hidden lines; `payload.items` stays what its readers know */
  items: QuestItemEntry[];
  updatedAt: string;
  handle: ContentHandle;
  record: ContentRecord;
  /**
   * DM roles: hidden objectives, notes and links. The row that is written to,
   * with what all rows of the quest say; `others`: further rows, stored by
   * two browsers at once before their id was fixed; `kept`: those that find
   * no room beside it and show nowhere until there is some.
   */
  secret: { id: string; payload: QuestSecretPayload; handle: ContentHandle; others?: SecretRow[]; kept?: SecretRow[] } | null;
  /** The veil members outside the audience see (DM roles read it too) */
  veilRow: { id: string; payload: QuestVeilPayload; handle: ContentHandle } | null;
  /** Secret passages of the text the reader can open */
  fragments: OpenFragment[];
}

/** A quest the reader can't open, only its veil */
export interface VeiledQuest {
  id: string;
  questId: string;
  payload: QuestVeilPayload;
}

export interface QuestBook {
  quests: OpenQuest[];
  /** Veils of quests the reader can't open */
  veiled: VeiledQuest[];
  settings: QuestSettingsPayload;
  settingsHandle: ContentHandle | null;
  /** Rows for DM roles these keys don't open, and every row that was loaded (`reconcileQuestLinks`) */
  closedIds: ReadonlySet<string>;
  known: ReadonlySet<string>;
}

/** The secret rows of one quest as one; every browser writes to the same of them. An objective players see already is hidden no more, whatever an old row says. */
function gatherRows(questId: string, stored: readonly (SecretRow & { at: string })[], shown: ReadonlySet<string>): NonNullable<OpenQuest['secret']> {
  const rows = stored.map((row) => ({ ...row, payload: withoutShown(row.payload, shown) }));
  const [first, ...others] = [...rows].sort((a, b) => (a.id < b.id ? -1 : 1));
  if (others.length === 0) return { id: first.id, payload: first.payload, handle: first.handle };
  const { payload, kept } = gatherSecrets(questId, first, [...rows].sort((a, b) => (a.at < b.at ? 1 : -1)));
  return { id: first.id, handle: first.handle, payload, others: others.filter((row) => !kept.includes(row)), ...(kept.length > 0 ? { kept } : {}) };
}

/** Rows beside the one that is written to still say something */
const isScattered = (secret: OpenQuest['secret']): boolean => secret?.others?.some((row) => !isEmptySecret(row.payload)) ?? false;

/** Quests, veils, categories and secret passages the reader can open */
export async function loadQuestBook(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<QuestBook> {
  const [records, fragments] = await Promise.all([fetchCampaignContent(campaignId, ['quest', 'quest_secret', 'quest_veil', 'quest_settings']), loadFragments(campaignId, keys, identity)]);
  const quests: Omit<OpenQuest, 'secret' | 'items' | 'veilRow' | 'fragments'>[] = [];
  const secretRows = new Map<string, (SecretRow & { at: string })[]>();
  const veils = new Map<string, NonNullable<OpenQuest['veilRow']>>();
  const closedIds = new Set<string>();
  let settings: { payload: QuestSettingsPayload; handle: ContentHandle; at: string } | null = null;
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(QUEST_CONTENT, record, keys, identity).catch(() => null);
      if (!opened?.ok) {
        if (record.kind === 'quest_secret' && (!opened || opened.reason === 'no-key')) closedIds.add(record.id);
        return;
      }
      const { value } = opened;
      if (value.kind === 'quest') quests.push({ id: record.id, visibility: record.visibility, payload: value.payload, stored: { origin: value.payload.origin, involved: value.payload.involved, ...(value.payload.items ? { items: value.payload.items } : {}) }, updatedAt: record.updatedAt, handle: opened.handle, record });
      else if (value.kind === 'quest_secret') {
        // The hidden place of a notice board is read with the boards (places.ts)
        if (isBoardPlace(value.payload)) return;
        const row = { id: record.id, payload: value.payload, handle: opened.handle, at: record.updatedAt };
        secretRows.set(value.payload.questId, [...(secretRows.get(value.payload.questId) ?? []), row]);
      } else if (value.kind === 'quest_veil') {
        if (!veils.has(value.payload.questId)) veils.set(value.payload.questId, { id: record.id, payload: value.payload, handle: opened.handle });
      } else if (value.kind === 'quest_settings') {
        // One row per campaign; the newest wins
        if (!settings || record.updatedAt > settings.at) settings = { payload: value.payload, handle: opened.handle, at: record.updatedAt };
      }
    }),
  );
  const shown = new Map(quests.map((quest) => [quest.id, new Set(quest.payload.objectives.map((objective) => objective.id))]));
  const secrets = new Map([...secretRows].map(([questId, rows]) => [questId, gatherRows(questId, rows, shown.get(questId) ?? new Set())]));
  const own = new Set(quests.map((quest) => quest.id));
  const chosen = settings as { payload: QuestSettingsPayload; handle: ContentHandle } | null;
  return {
    quests: quests.map((quest) => ({ ...quest, payload: mergeQuestLinks(quest.payload, secrets.get(quest.id)?.payload.links), items: mergeQuestItems(quest.stored.items, secrets.get(quest.id)?.payload), secret: secrets.get(quest.id) ?? null, veilRow: veils.get(quest.id) ?? null, fragments: fragments.get(quest.id) ?? [] })),
    veiled: [...veils.entries()].filter(([questId]) => !own.has(questId)).map(([questId, row]) => ({ id: row.id, questId, payload: row.payload })),
    settings: chosen?.payload ?? DEFAULT_QUEST_SETTINGS,
    settingsHandle: chosen?.handle ?? null,
    closedIds,
    known: new Set(records.map((record) => record.id)),
  };
}

export async function loadQuests(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenQuest[]> {
  return (await loadQuestBook(campaignId, keys, identity)).quests;
}

/** DM roles: stores the quest categories */
export async function saveQuestSettings(campaignId: string, settings: QuestSettingsPayload, previous: ContentHandle | null, keys: CampaignKeys, identity: Identity): Promise<void> {
  await saveWithRetry(() => saveCampaignContent(QUEST_CONTENT, { campaignId, kind: 'quest_settings', visibility: 'party', payload: settings, ...(previous ? { previous } : { id: uuidV7() }) }, keys, identity));
}

export { fetchWikiRecipients as fetchQuestRecipients };
export type QuestRecipients = WikiRecipients;

export interface SaveQuestInput {
  campaignId: string;
  /** Id of a new quest */
  id: string;
  payload: QuestPayload;
  visibility: QuestVisibility;
  notes: string;
  hiddenObjectives: QuestObjective[];
  /** Everything the quest is about, hidden lines too; missing keeps the stored ones */
  items?: QuestItemEntry[];
  previous: OpenQuest | null;
  /** Secret passages of the text; missing keeps the stored ones */
  fragments?: FragmentDraft[];
  /** Reward parts handed out; missing keeps the stored list */
  paid?: PaidPart[];
  /** The passed deadline a DM role ignores; missing keeps the stored one */
  ignoredDeadline?: GameDate;
  /** False when the change is logged elsewhere (acceptance) */
  logStatus?: boolean;
}

/** The secret passages as stored, for saves that don't edit them */
export const storedFragments = (quest: OpenQuest | null): FragmentDraft[] =>
  (quest?.fragments ?? []).map((fragment) => ({ id: fragment.id, audience: fragment.payload.audience, text: fragment.payload.text }));

/**
 * The visibility to save a quest with: the intended share, or `gm` for quests
 * stored DM-only before phase Q2 (no `share`), which stay DM-only until the
 * Release action (`releaseShare`).
 */
export const questShare = (quest: Pick<OpenQuest, 'payload' | 'visibility'>): QuestVisibility =>
  quest.payload.share ?? (quest.payload.audience ? 'selected' : quest.visibility === 'gm' ? 'gm' : 'party');

/** The visibility the Release action gives a quest */
export const releaseShare = (quest: Pick<OpenQuest, 'payload'>): 'party' | 'selected' =>
  quest.payload.share ?? (quest.payload.audience ? 'selected' : 'party');

/**
 * How a quest is stored: drafts and DM-only quests keep visibility `gm`; a
 * DM-only quest gets no `share`, so a later quick change can't release it.
 */
export function questStorage(visibility: QuestVisibility, status: QuestPayload['status']): { share: 'party' | 'selected' | null; released: boolean } {
  const share = visibility === 'gm' ? null : visibility;
  return { share, released: status !== 'draft' && share !== null };
}

const objectiveIds = (quest: Pick<QuestPayload, 'objectives'>, hidden: readonly QuestObjective[]) => ({ open: new Set(quest.objectives.map(({ id }) => id)), hidden: new Set(hidden.map(({ id }) => id)) });

/** Stores the secret row of a quest, on top of `previous` or as its first; every browser makes the same first row, so only one of them can */
async function storeSecret(campaignId: string, questId: string, previous: ContentHandle | undefined, payload: QuestSecretPayload, keys: CampaignKeys, identity: Identity): Promise<ContentHandle> {
  const store = (at: { previous: ContentHandle; rekey?: boolean } | { id: string }) =>
    saveWithRetry(() => saveCampaignContent(QUEST_CONTENT, { campaignId, kind: 'quest_secret', visibility: 'gm', payload, ...at }, keys, identity));
  if (previous) return store({ previous });
  const dm = keys.keys.dm;
  if (!dm) throw new Error('keys-missing');
  const rowId = await questSecretRowId(campaignId, questId, dm.key);
  return store({ id: rowId }).catch(async (err: unknown) => {
    const lost = err instanceof ContentRequestError && err.status === 409 ? await unreadableRow(QUEST_CONTENT, campaignId, 'quest_secret', rowId, keys, identity) : null;
    if (!lost) throw err;
    return store({ previous: lost, rekey: true });
  });
}

/**
 * Stores the quest row, its secret row, its veil and its secret passages;
 * logs a status change. A draft is stored for DM roles only, and so are its
 * passages, until it is released. Returns the quest id.
 */
export async function saveQuest(input: SaveQuestInput, recipients: QuestRecipients, keys: CampaignKeys, identity: Identity): Promise<string> {
  const { campaignId, previous } = input;
  const id = previous?.id ?? input.id;
  const { share, released } = questStorage(input.visibility, input.payload.status);
  const payload: QuestPayload = keepAiMark({ ...input.payload }, previous?.payload);
  if (share) payload.share = share;
  else delete payload.share;
  if (share !== 'selected') {
    delete payload.audience;
    delete payload.veil;
  }
  if (!questEnding(payload.status) || !payload.endNote?.trim()) delete payload.endNote;
  // Offered on a board shown by place: only the characters there read it (F3)
  const byPlace = released && share === 'party' && payload.status === 'offered' && payload.place !== undefined;
  if (!byPlace) delete payload.place;
  let visibility: CampaignContentVisibility = released ? input.visibility : 'gm';
  let questRecipients: ReturnType<typeof audiencePlan>['recipients'] | undefined;
  const audience = byPlace ? payload.place : released && input.visibility === 'selected' ? (payload.audience ?? 'gm') : null;
  if (audience) {
    const target = audiencePlan(audience, recipients, previous?.record ?? null);
    visibility = target.visibility;
    if (target.visibility === 'selected' && (target.stale || previous?.visibility !== 'selected')) questRecipients = target.recipients;
  }
  const entries = input.items ?? previous?.items ?? [];
  const visible = linksWorld(payload) || namesCampaignItem(entries) ? await contentVisibility(campaignId) : null;
  const { open, hidden } = splitQuestLinks(payload, previous?.stored ?? null, (linked) => visible?.get(linked));
  const { open: openItems, hidden: hiddenItems } = splitQuestItems(entries, objectiveIds(payload, input.hiddenObjectives), previous?.stored.items, (item) => visible?.get(item));
  delete payload.items;
  if (openItems) payload.items = openItems;
  let secretHandle = previous?.secret?.handle;
  const saveSecret = async (content: QuestSecretPayload) => {
    secretHandle = await storeSecret(campaignId, id, secretHandle, content, keys, identity);
  };
  // The secret row holds a link or an item before the quest stops naming it, so no interruption loses one. It is written even when
  // it holds the link already: another browser that prepared the same and is refused then can't take it back.
  const before: QuestSecretPayload = previous?.secret?.payload ?? emptySecret(id);
  const links = hidden && joinHidden(before.links, hidden);
  const scattered = isScattered(previous?.secret ?? null);
  let held = before;
  let prepared = false;
  // Only what leaves the quest needs to be there first; lines that were hidden all along change with everything else
  const leaving = saysHidden(previous?.stored.items, hiddenItems);
  if (previous && (scattered || leaving || (links && (namesHidden(previous.stored, hidden) || JSON.stringify(links) !== JSON.stringify(before.links))))) {
    held = { ...before, ...(links ? { links } : {}), ...(leaving ? joinItemSecrets(itemSecretsOf(before), hiddenItems) : {}) };
    await saveSecret(held);
    prepared = true;
    for (const row of previous.secret?.others ?? []) {
      if (!isEmptySecret(row.payload)) await saveWithRetry(() => saveCampaignContent(QUEST_CONTENT, { campaignId, kind: 'quest_secret', visibility: 'gm', payload: emptySecret(id), previous: row.handle }, keys, identity));
    }
  }
  await saveWithRetry(() =>
    saveCampaignContent(
      QUEST_CONTENT,
      { campaignId, kind: 'quest', visibility, payload: { ...payload, ...open }, ...(previous ? { previous: previous.handle } : { id }), ...(questRecipients ? { recipients: questRecipients } : {}) },
      keys,
      identity,
    ),
  ).catch(async (err: unknown) => {
    // Somebody else changed the quest: what it says now must not meet the links meant for ours
    if (prepared && held !== before && err instanceof ContentRequestError && err.status >= 400 && err.status < 500) {
      await saveSecret(before).catch((undoErr: unknown) => console.error('[quests] Taking hidden links back failed:', undoErr instanceof ContentRequestError ? undoErr.status : 'unknown'));
    }
    throw err;
  });

  const paid = input.paid ?? previous?.secret?.payload.paid ?? [];
  const paying = Object.fromEntries(Object.entries(previous?.secret?.payload.paying ?? {}).filter(([part]) => !paid.includes(part)));
  const ignored = input.ignoredDeadline ?? previous?.secret?.payload.ignoredDeadline;
  const secret: QuestSecretPayload = { v: 1, questId: id, notes: input.notes.trim(), objectives: input.hiddenObjectives, ...(paid.length > 0 ? { paid } : {}), ...(Object.keys(paying).length > 0 ? { paying } : {}), ...(ignored ? { ignoredDeadline: ignored } : {}), ...(hidden ? { links: hidden } : {}), ...hiddenItems };
  // A row is only emptied while its quest exists, never deleted: whoever read it before must find it changed
  if (secretHandle ? JSON.stringify(held) !== JSON.stringify(secret) : !isEmptySecret(secret)) await saveSecret(secret);

  // The veil for members outside the audience, only once released
  const veil: QuestVeilPayload | null =
    released && share === 'selected' && payload.veil && showsVeil(payload.status, previous && { status: previous.payload.status, veil: Boolean(previous.payload.veil), row: previous.veilRow !== null }) ? questVeil(id, payload, payload.veil) : null;
  if (veil) {
    if (!previous?.veilRow || JSON.stringify(previous.veilRow.payload) !== JSON.stringify(veil)) {
      const handle = previous?.veilRow?.handle;
      await saveWithRetry(() => saveCampaignContent(QUEST_CONTENT, { campaignId, kind: 'quest_veil', visibility: 'party', payload: veil, ...(handle ? { previous: handle } : { id: uuidV7() }) }, keys, identity));
    }
  } else if (previous?.veilRow) {
    await deleteCampaignContent(campaignId, previous.veilRow.id);
  }

  const drafts = input.fragments ?? storedFragments(previous);
  if (drafts.length > 0 || (previous?.fragments.length ?? 0) > 0) {
    await saveFragments(campaignId, id, payload.text, drafts, previous?.fragments ?? [], recipients, keys, identity, released ? undefined : 'gm');
  }

  if (input.logStatus !== false) {
    const wasReleased = previous ? isReleased(previous.payload, previous.visibility) : false;
    const event = released ? questLogStatus(wasReleased ? previous!.payload.status : 'draft', payload.status) : null;
    if (event) await logQuestStatus(campaignId, id, event);
  }
  return id;
}

async function logQuestStatus(campaignId: string, questId: string, status: NonNullable<ReturnType<typeof questLogStatus>>): Promise<void> {
  // The quest is saved; a missing log entry is not worth failing for
  try {
    const response = await apiFetch(`/api/campaigns/${campaignId}/quest-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ questId, status }),
    });
    if (!response.ok) console.error('[quests] Logging the status failed:', response.status);
  } catch (err) {
    console.error('[quests] Logging the status failed:', err);
  }
}

export async function deleteQuest(campaignId: string, quest: OpenQuest): Promise<void> {
  await deleteFragments(campaignId, quest.fragments);
  if (quest.veilRow) await deleteCampaignContent(campaignId, quest.veilRow.id);
  for (const row of quest.secret ? [quest.secret, ...(quest.secret.others ?? []), ...(quest.secret.kept ?? [])] : []) await deleteCampaignContent(campaignId, row.id);
  await deleteCampaignContent(campaignId, quest.id);
}

/** DM roles: brings quests with an audience in line with the current parties. Returns how many rows were stored. */
export async function reconcileQuests(campaignId: string, quests: readonly OpenQuest[], recipients: QuestRecipients, keys: CampaignKeys, identity: Identity): Promise<number> {
  let stored = 0;
  for (const quest of quests) {
    // Drafts stay with DM roles until they are released
    const audience = quest.payload.place ?? quest.payload.audience;
    if (!audience || !isReleased(quest.payload, quest.visibility)) continue;
    const target = audiencePlan(audience, recipients, quest.record);
    if (!target.stale) continue;
    await saveWithRetry(() =>
      saveCampaignContent(
        QUEST_CONTENT,
        { campaignId, kind: 'quest', visibility: target.visibility, payload: storedQuest(quest), previous: quest.handle, rekey: true, ...(target.visibility === 'selected' ? { recipients: target.recipients } : {}) },
        keys,
        identity,
      ),
    );
    stored++;
  }
  return stored;
}

/** The whole run for `AudienceAutomat`; leaves the quests alone when none can have an audience */
export async function reconcileQuestAudiences(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  if (!(await fetchContentOutline(campaignId)).some((row) => row.kind === 'quest' && mayHaveAudience(row))) return 0;
  const [quests, recipients] = await Promise.all([loadQuests(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity)]);
  return reconcileQuests(campaignId, quests, recipients, keys, identity);
}

/** Another DM browser may have stored the quest meanwhile; the next try reads it anew */
const LINK_TRIES = 3;

/**
 * DM roles: moves links to something that became hidden out of the quests,
 * and back once it is opened up; also brings quests in line that were stored
 * before. Touches no other quest. Returns the titles of quests that still
 * name something hidden because it could not be stored.
 */
export async function reconcileQuestLinks(campaignId: string, keys: CampaignKeys, identity: Identity, onHiding?: OnHiding): Promise<{ stored: number; failed: string[] }> {
  const run = { stored: 0, failed: [] as string[] };
  const outline = await fetchContentOutline(campaignId);
  if (!outline.some((row) => row.kind === 'quest')) return run;
  const misplaced = (quests: readonly OpenQuest[], visibilityOf: VisibilityOf) =>
    quests.filter((quest) => {
      const { open, hidden } = splitQuestLinks(quest.payload, quest.stored, visibilityOf);
      const items = splitQuestItems(quest.items, objectiveIds(quest.payload, quest.secret?.payload.objectives ?? []), quest.stored.items, visibilityOf);
      const { items: _items, ...links } = quest.stored;
      if (JSON.stringify([items.open, items.hidden]) !== JSON.stringify([quest.stored.items, itemSecretsOf(quest.secret?.payload ?? {})])) return true;
      return isScattered(quest.secret) || JSON.stringify([open, hidden]) !== JSON.stringify([links, quest.secret?.payload.links]);
    });
  const known = new Map(outline.map((row) => [row.id, row.visibility]));
  for (let left = LINK_TRIES; left > 0; left--) {
    const book = await loadQuestBook(campaignId, keys, identity);
    if (left === LINK_TRIES && misplaced(book.quests, (id) => known.get(id)).length === 0) return run;
    // The shared outline may be a minute old; before anything is written, ask again
    const rows = await requestContentOutline(campaignId);
    const fresh = new Map(rows.map((row) => [row.id, row.visibility]));
    // The secret row of this quest may be one this page can't read: it must not get a second one beside it
    const closed = rows.some((row) => row.kind === 'quest_secret' && (book.closedIds.has(row.id) || !book.known.has(row.id)));
    const wrong = misplaced(book.quests, (id) => fresh.get(id));
    run.failed = [];
    if (wrong.length === 0) break;
    onHiding?.(
      wrong.flatMap((quest) => {
        const { hidden } = splitQuestLinks(quest.payload, quest.stored, (id) => fresh.get(id));
        const items = splitQuestItems(quest.items, objectiveIds(quest.payload, quest.secret?.payload.objectives ?? []), quest.stored.items, (id) => fresh.get(id));
        return quest.visibility !== 'gm' && ((hidden && namesHidden(quest.stored, hidden)) || saysHidden(quest.stored.items, items.hidden)) ? [quest.payload.title] : [];
      }),
    );
    const recipients = await fetchWikiRecipients(campaignId, identity);
    for (const quest of wrong) {
      try {
        if (closed && !quest.secret) throw new Error('row-not-readable');
        await saveQuest(
          { campaignId, id: quest.id, payload: quest.payload, visibility: questShare(quest), notes: quest.secret?.payload.notes ?? '', hiddenObjectives: quest.secret?.payload.objectives ?? [], previous: quest, logStatus: false },
          recipients,
          keys,
          identity,
        );
        run.stored++;
      } catch (err) {
        // One quest never keeps the others from being brought in line
        console.error('[quests] Bringing the links of a quest in line failed:', err instanceof ContentRequestError ? err.status : 'unknown');
        run.failed.push(quest.payload.title);
      }
    }
    if (run.failed.length === 0) break;
  }
  return run;
}

/** Quests a world node offers (its quest board): status offered, origin the node or a node inside it */
export function questBoard(quests: readonly OpenQuest[], worldId: string, inside: ReadonlySet<string> = new Set()): OpenQuest[] {
  return quests.filter((quest) => quest.payload.status === 'offered' && quest.payload.origin.worldId !== null && (quest.payload.origin.worldId === worldId || inside.has(quest.payload.origin.worldId)));
}

/** Characters who receive the reward: direct contractors and active members of contractor parties */
export function rewardCharacters(quest: Pick<QuestPayload, 'contractors'>, memberships: readonly { partyId: string; characterId: string; status: string }[]): string[] {
  const result = new Set(quest.contractors.characters);
  for (const row of memberships) if (row.status === 'active' && quest.contractors.parties.includes(row.partyId)) result.add(row.characterId);
  return [...result];
}

/** Who took the quest on as holders of items: the parties' chests and the characters */
export const contractorHolders = (quest: Pick<QuestPayload, 'contractors'>, memberships: Parameters<typeof rewardCharacters>[1]): string[] => [...quest.contractors.parties.map((id) => `party:${id}`), ...rewardCharacters(quest, memberships)];

/** Titles of the quests the reader can open (campaign log) */
export async function loadQuestTitles(campaignId: string, identity: Identity): Promise<Map<string, string>> {
  const keys = await ensureCampaignKeys(campaignId, identity);
  return new Map((await loadQuests(campaignId, keys, identity)).map((quest) => [quest.id, quest.payload.title]));
}

/** The quest page, or one quest on it */
export const questsPath = (campaignPublicId: string, questId?: string | null): string => `${campaignPath(campaignPublicId)}/quests${questId ? `?quest=${questId}` : ''}`;

// ---------------------------------------------------------------------------
// Acceptance (phase Q2)
// ---------------------------------------------------------------------------

export interface QuestAcceptance {
  questId: string;
  characterId: string | null;
  partyId: string | null;
  acceptedBy: string;
  createdAt: string;
}

export class QuestRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

const acceptUrl = (campaignId: string) => `/api/campaigns/${campaignId}/quest-acceptances`;

const acceptError: ErrorFactory = (status, message, body) =>
  new QuestRequestError(status, message ?? '', isObject(body) && typeof body.code === 'string' ? body.code : undefined);

const acceptanceWire: Parser<QuestAcceptance> = obj({ questId: str, characterId: nullable(str), partyId: nullable(str), acceptedBy: str, createdAt: str });

export async function fetchAcceptances(campaignId: string): Promise<QuestAcceptance[]> {
  return (await fetchWire(acceptUrl(campaignId), undefined, looseObject({ acceptances: arr(acceptanceWire) }), acceptError)).acceptances;
}

export async function acceptQuest(campaignId: string, questId: string, characterId: string | null, partyId: string | null): Promise<void> {
  await fetchWire(acceptUrl(campaignId), { method: 'POST', body: JSON.stringify({ questId, characterId, partyId }) }, raw, acceptError);
}

export async function withdrawAcceptance(campaignId: string, questId: string): Promise<void> {
  await fetchWire(`${acceptUrl(campaignId)}?quest=${encodeURIComponent(questId)}`, { method: 'DELETE' }, raw, acceptError);
}

/** Whether an acceptance fits the quest: a character for single quests, a party for party quests */
export function acceptanceFits(quest: QuestPayload, acceptance: QuestAcceptance): boolean {
  return questKindOf(quest) === 'single' ? acceptance.partyId === null && acceptance.characterId !== null : acceptance.partyId !== null;
}

/** The quest after its acceptance: active, with the acceptor as contractor */
export function acceptedPayload(quest: QuestPayload, acceptance: QuestAcceptance): QuestPayload {
  const contractors = { parties: [...quest.contractors.parties], characters: [...quest.contractors.characters] };
  if (acceptance.partyId) contractors.parties = [...new Set([...contractors.parties, acceptance.partyId])];
  else if (acceptance.characterId) contractors.characters = [...new Set([...contractors.characters, acceptance.characterId])];
  return { ...quest, status: 'active', contractors };
}

const REWARD_TRIES = 3;

/** Runs `change` on the quest as it stands, and again when somebody else saved at the same moment; null when there is no such quest */
async function onFreshQuest<T>(campaignId: string, questId: string, keys: CampaignKeys, identity: Identity, change: (quest: OpenQuest) => Promise<T>): Promise<T | null> {
  for (let left = REWARD_TRIES; ; left--) {
    const quest = (await loadQuestBook(campaignId, keys, identity)).quests.find((entry) => entry.id === questId);
    if (!quest) return null;
    try {
      return await change(quest);
    } catch (err) {
      if (!(err instanceof ContentRequestError) || err.status !== 409 || left <= 1) throw err;
    }
  }
}

/** Says in the secret row alone what became of the reward: one row, so of two saves on top of the same version one is refused */
async function saveReward(campaignId: string, quest: OpenQuest, reward: Pick<QuestSecretPayload, 'paid' | 'paying'>, keys: CampaignKeys, identity: Identity): Promise<OpenQuest> {
  const payload = parseQuestSecret({ ...(quest.secret?.payload ?? emptySecret(quest.id)), ...reward });
  if (!payload) throw new Error('reward-invalid');
  const handle = await storeSecret(campaignId, quest.id, quest.secret?.handle, payload, keys, identity);
  return { ...quest, secret: { ...quest.secret, id: handle.id, payload, handle } };
}

/**
 * Says on the quest that `claim` hands these parts out, before anything is
 * given: the server takes only one save on top of a version, so of two DM
 * roles one is first and the other learns it here. `paid`: handed out already,
 * `started`: somebody else began (a distribution that broke off, too, so the
 * part stays unpaid and can be handed out with `force`).
 */
export async function claimQuestParts(campaignId: string, questId: string, parts: readonly PaidPart[], claim: string, force: boolean, keys: CampaignKeys, identity: Identity): Promise<'claimed' | 'paid' | 'started'> {
  const state = await onFreshQuest(campaignId, questId, keys, identity, async (quest) => {
    const { paid = [], paying = {} } = quest.secret?.payload ?? {};
    if (!force && parts.some((part) => paid.includes(part))) return 'paid';
    if (!force && parts.some((part) => paying[part] !== undefined && paying[part] !== claim)) return 'started';
    const open = parts.filter((part) => paying[part] !== claim && !paid.includes(part));
    if (open.length > 0) await saveReward(campaignId, quest, { paying: { ...paying, ...Object.fromEntries(open.map((part) => [part, claim])) } }, keys, identity);
    return 'claimed';
  });
  // Deleted meanwhile: the reward can still be given, and booking it says so
  return state ?? 'claimed';
}

/**
 * Marks reward parts handed out (and sets the status) once their distribution
 * is confirmed (audit WP-14); the quest is read fresh, so parts paid
 * meanwhile stay paid. A quest somebody else ended meanwhile keeps its end;
 * `ended` says whether this save ended it, so what depends on the end happens
 * once. The parts come first: were it to break off there, they are not handed
 * out again, and the quest can still be ended.
 */
export async function bookQuestParts(campaignId: string, questId: string, parts: PaidPart[], change: { status?: QuestStatus; endNote?: string }, keys: CampaignKeys, identity: Identity): Promise<{ ended: boolean; contractors: QuestPayload['contractors'] }> {
  const booked = await onFreshQuest(campaignId, questId, keys, identity, async (stored) => {
    const { paid = [], paying = {} } = stored.secret?.payload ?? {};
    const news = parts.some((part) => !paid.includes(part) || paying[part] !== undefined);
    const quest = news ? await saveReward(campaignId, stored, { paid: [...new Set([...paid, ...parts])], paying: Object.fromEntries(Object.entries(paying).filter(([part]) => !parts.includes(part))) }, keys, identity) : stored;
    const status = questEnding(quest.payload.status) ? undefined : change.status;
    if (status && status !== quest.payload.status) {
      await saveQuest(
        {
          campaignId,
          id: quest.id,
          payload: { ...quest.payload, status, endNote: change.endNote },
          visibility: questShare(quest),
          notes: quest.secret?.payload.notes ?? '',
          hiddenObjectives: quest.secret?.payload.objectives ?? [],
          previous: quest,
          fragments: storedFragments(quest),
        },
        await fetchWikiRecipients(campaignId, identity),
        keys,
        identity,
      );
    }
    return { ended: status !== undefined && questEnding(status) !== null, contractors: quest.payload.contractors };
  });
  if (!booked) throw new Error('quest-missing');
  return booked;
}

/** Whether the acceptor already is a contractor of the quest (the acceptance was applied) */
export const acceptanceApplied = (quest: QuestPayload, acceptance: QuestAcceptance): boolean =>
  acceptance.partyId ? quest.contractors.parties.includes(acceptance.partyId) : acceptance.characterId !== null && quest.contractors.characters.includes(acceptance.characterId);

/**
 * DM browsers: applies new acceptances (quest becomes active, acceptor a
 * contractor) and withdraws those that don't fit the quest. Returns how
 * many quests changed.
 */
const handledAcceptances = new Set<string>();
const acceptanceKey = (acceptance: QuestAcceptance) => `${acceptance.questId}|${acceptance.createdAt}`;

export async function processAcceptances(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const acceptances = (await fetchAcceptances(campaignId)).filter((acceptance) => !handledAcceptances.has(acceptanceKey(acceptance)));
  if (acceptances.length === 0) return 0;
  const book = await loadQuestBook(campaignId, keys, identity);
  // Quests that are no longer offered: an acceptance that made its acceptor a
  // contractor was applied before (here or in another DM browser); any other
  // was posted for a quest that wasn't offered and is withdrawn.
  for (const acceptance of acceptances) {
    const quest = book.quests.find((entry) => entry.id === acceptance.questId);
    if (!quest || quest.payload.status === 'offered') continue;
    if (!acceptanceApplied(quest.payload, acceptance)) await withdrawAcceptance(campaignId, acceptance.questId);
    handledAcceptances.add(acceptanceKey(acceptance));
  }
  let recipients: QuestRecipients | null = null;
  let changed = 0;
  for (const acceptance of acceptances) {
    const quest = book.quests.find((entry) => entry.id === acceptance.questId);
    if (!quest || quest.payload.status !== 'offered') continue;
    if (!acceptanceFits(quest.payload, acceptance)) {
      await withdrawAcceptance(campaignId, acceptance.questId);
      continue;
    }
    recipients ??= await fetchWikiRecipients(campaignId, identity);
    await saveQuest(
      {
        campaignId,
        id: quest.id,
        payload: acceptedPayload(quest.payload, acceptance),
        visibility: questShare(quest),
        notes: quest.secret?.payload.notes ?? '',
        hiddenObjectives: quest.secret?.payload.objectives ?? [],
        previous: quest,
        logStatus: false,
      },
      recipients,
      keys,
      identity,
    );
    handledAcceptances.add(acceptanceKey(acceptance));
    changed++;
  }
  return changed;
}

/** Category of a quest (or its veil) for grouping */
export { questCategoryOf };
