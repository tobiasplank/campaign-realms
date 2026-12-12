/**
 * Loading and saving quests (phase Q). A quest is campaign content of kind
 * 'quest' for all members, DM roles or an audience of parties and
 * characters; its hidden objectives and DM notes are a 'quest_secret' row
 * (DM key). Audiences follow party changes through `reconcileQuests`, run
 * by the campaign workspace's reconciler next to the wiki's.
 */
import type { Identity } from '../crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { campaignPath } from '../campaign/invites';
import { uuidV7 } from '../crypto/campaignContent';
import { deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import type { ContentRecord } from '../campaignContent/wire';
import type { CampaignContentVisibility } from '../../types/database.types';
import { audiencePlan, fetchWikiRecipients, type WikiRecipients } from '../wiki/store';
import { parseAudience } from '../wiki/audience';
import { OPEN_QUEST_STATUSES, questLogStatus, type QuestObjective, type QuestPayload, type QuestSecretPayload } from './quest';

export type QuestVisibility = Extract<CampaignContentVisibility, 'party' | 'gm' | 'selected'>;

export interface OpenQuest {
  id: string;
  visibility: CampaignContentVisibility;
  payload: QuestPayload;
  updatedAt: string;
  handle: ContentHandle;
  record: ContentRecord;
  /** DM roles: hidden objectives and notes */
  secret: { id: string; payload: QuestSecretPayload; handle: ContentHandle } | null;
}

export async function loadQuests(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenQuest[]> {
  const records = await fetchCampaignContent(campaignId, ['quest', 'quest_secret']);
  const quests: Omit<OpenQuest, 'secret'>[] = [];
  const secrets = new Map<string, NonNullable<OpenQuest['secret']>>();
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(record, keys, identity).catch(() => null);
      if (!opened?.ok) return;
      if (opened.value.kind === 'quest') quests.push({ id: record.id, visibility: record.visibility, payload: opened.value.payload, updatedAt: record.updatedAt, handle: opened.handle, record });
      else if (opened.value.kind === 'quest_secret') {
        const current = secrets.get(opened.value.payload.questId);
        if (!current) secrets.set(opened.value.payload.questId, { id: record.id, payload: opened.value.payload, handle: opened.handle });
      }
    }),
  );
  return quests.map((quest) => ({ ...quest, secret: secrets.get(quest.id) ?? null }));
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
  previous: OpenQuest | null;
}

/** Stores the quest row and its secret row; logs a status change. Returns the quest id. */
export async function saveQuest(input: SaveQuestInput, recipients: QuestRecipients, keys: CampaignKeys, identity: Identity): Promise<string> {
  const { campaignId, previous } = input;
  const id = previous?.id ?? input.id;
  const payload: QuestPayload = { ...input.payload };
  if (input.visibility !== 'selected') delete payload.audience;
  let visibility: CampaignContentVisibility = input.visibility;
  let questRecipients: ReturnType<typeof audiencePlan>['recipients'] | undefined;
  if (input.visibility === 'selected') {
    const target = audiencePlan(payload.audience ?? 'gm', recipients, previous?.record ?? null);
    visibility = target.visibility;
    if (target.visibility === 'selected' && (target.stale || previous?.visibility !== 'selected')) questRecipients = target.recipients;
  }
  await saveWithRetry(() =>
    saveCampaignContent(
      { campaignId, kind: 'quest', visibility, payload, ...(previous ? { previous: previous.handle } : { id }), ...(questRecipients ? { recipients: questRecipients } : {}) },
      keys,
      identity,
    ),
  );

  const secret: QuestSecretPayload = { v: 1, questId: id, notes: input.notes.trim(), objectives: input.hiddenObjectives };
  const empty = !secret.notes && secret.objectives.length === 0;
  if (previous?.secret) {
    if (empty) await deleteCampaignContent(campaignId, previous.secret.id);
    else if (JSON.stringify(previous.secret.payload) !== JSON.stringify(secret)) {
      const handle = previous.secret.handle;
      await saveWithRetry(() => saveCampaignContent({ campaignId, kind: 'quest_secret', visibility: 'gm', payload: secret, previous: handle }, keys, identity));
    }
  } else if (!empty) {
    await saveWithRetry(() => saveCampaignContent({ campaignId, kind: 'quest_secret', visibility: 'gm', payload: secret, id: uuidV7() }, keys, identity));
  }

  const event = questLogStatus(previous?.payload.status ?? null, payload.status);
  if (event) await logQuestStatus(campaignId, id, event);
  return id;
}

async function logQuestStatus(campaignId: string, questId: string, status: NonNullable<ReturnType<typeof questLogStatus>>): Promise<void> {
  // The quest is saved; a missing log entry is not worth failing for
  try {
    const response = await fetch(`/api/campaigns/${campaignId}/quest-status`, {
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
  if (quest.secret) await deleteCampaignContent(campaignId, quest.secret.id);
  await deleteCampaignContent(campaignId, quest.id);
}

/** DM roles: brings quests with an audience in line with the current parties. Returns how many rows were stored. */
export async function reconcileQuests(campaignId: string, quests: readonly OpenQuest[], recipients: QuestRecipients, keys: CampaignKeys, identity: Identity): Promise<number> {
  let stored = 0;
  for (const quest of quests) {
    if (!quest.payload.audience) continue;
    const target = audiencePlan(quest.payload.audience, recipients, quest.record);
    if (!target.stale) continue;
    await saveWithRetry(() =>
      saveCampaignContent(
        { campaignId, kind: 'quest', visibility: target.visibility, payload: quest.payload, previous: quest.handle, rekey: true, ...(target.visibility === 'selected' ? { recipients: target.recipients } : {}) },
        keys,
        identity,
      ),
    );
    stored++;
  }
  return stored;
}

/** The whole run for the workspace reconciler; skips the decryption when no quest can have an audience */
export async function reconcileQuestAudiences(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const records = await fetchCampaignContent(campaignId, ['quest']);
  if (!records.some((record) => record.visibility === 'selected' || record.rekeyRequired)) return 0;
  const [quests, recipients] = await Promise.all([loadQuests(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity)]);
  return reconcileQuests(campaignId, quests, recipients, keys, identity);
}

/** Quests a world node offers (its quest board): status offered, origin the node or a node inside it */
export function questBoard(quests: readonly OpenQuest[], worldId: string, inside: ReadonlySet<string> = new Set()): OpenQuest[] {
  return quests.filter((quest) => quest.payload.status === 'offered' && quest.payload.origin.worldId !== null && (quest.payload.origin.worldId === worldId || inside.has(quest.payload.origin.worldId)));
}

/** Whether a character works on a quest, directly or through one of its parties */
export function questOf(quest: QuestPayload, characterId: string, partiesOf: (characterId: string) => readonly string[]): boolean {
  return quest.contractors.characters.includes(characterId) || partiesOf(characterId).some((party) => quest.contractors.parties.includes(party));
}

/** Characters who receive the reward: direct contractors and active members of contractor parties */
export function rewardCharacters(quest: QuestPayload, memberships: readonly { partyId: string; characterId: string; status: string }[]): string[] {
  const result = new Set(quest.contractors.characters);
  for (const row of memberships) if (row.status === 'active' && quest.contractors.parties.includes(row.partyId)) result.add(row.characterId);
  return [...result];
}

export const isOpenQuest = (quest: QuestPayload): boolean => OPEN_QUEST_STATUSES.includes(quest.status);

/** Audience of a quest as parties and characters (empty for DM only) */
export const questAudience = (quest: QuestPayload) => parseAudience(quest.audience ?? 'gm');

/** Titles of the quests the reader can open (campaign log) */
export async function loadQuestTitles(campaignId: string, identity: Identity): Promise<Map<string, string>> {
  const keys = await ensureCampaignKeys(campaignId, identity);
  return new Map((await loadQuests(campaignId, keys, identity)).map((quest) => [quest.id, quest.payload.title]));
}

/** The quest page, or one quest on it */
export const questsPath = (campaignPublicId: string, questId?: string | null): string => `${campaignPath(campaignPublicId)}/quests${questId ? `?quest=${questId}` : ''}`;
