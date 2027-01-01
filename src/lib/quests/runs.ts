/**
 * What DM browsers do with quests by themselves (phase Q): audiences follow
 * the parties, hidden links move out, acceptances are applied, and a
 * confirmed distribution marks its reward parts as paid. Apart from
 * `index.ts`, so the quest page loads without it.
 */
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, fetchContentOutline, requestContentOutline } from '../campaignContent/client';
import { isDue, leavesAlone, playersRead, saveByRun } from '../campaignContent/runs';
import { mayUse } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import { audiencePlan, fetchWikiRecipients, mayHaveAudience } from '../wiki/store';
import type { OnHiding, VisibilityOf } from '../world/links';
import {
  acceptanceApplied,
  acceptanceFits,
  acceptedPayload,
  fetchAcceptances,
  isScattered,
  loadQuestBook,
  loadQuests,
  objectiveIds,
  questRows,
  questShare,
  saveQuest,
  storedFragments,
  storeSecret,
  withdrawAcceptance,
  type OpenQuest,
  type QuestAcceptance,
  type QuestRecipients,
} from './index';
import { QUEST_CONTENT } from './kinds';
import { emptySecret, namesHidden, splitQuestLinks, storedQuest } from './links';
import { isReleased, parseQuestSecret, questEnding, type PaidPart, type QuestPayload, type QuestSecretPayload, type QuestStatus } from './quest';
import { itemSecretsOf, saysHidden, splitQuestItems } from './questItems';

/** DM roles: brings quests with an audience in line with the current parties. Returns how many rows were stored. */
export async function reconcileQuests(campaignId: string, quests: readonly OpenQuest[], recipients: QuestRecipients, keys: CampaignKeys, identity: Identity): Promise<number> {
  let stored = 0;
  for (const quest of quests) {
    // Drafts stay with DM roles until they are released
    const audience = quest.payload.place ?? quest.payload.audience;
    if (!audience || !isReleased(quest.payload, quest.visibility)) continue;
    const target = audiencePlan(audience, recipients, quest.record);
    if (!target.stale) continue;
    const done = await saveByRun(
      QUEST_CONTENT,
      { campaignId, kind: 'quest', visibility: target.visibility, payload: storedQuest(quest), previous: quest.handle, rekey: true, ...(target.visibility === 'selected' ? { recipients: target.recipients } : {}) },
      keys,
      identity,
    );
    if (done) stored++;
  }
  return stored;
}

/** The whole run for `AudienceAutomat`; leaves the quests alone when none can have an audience */
export async function reconcileQuestAudiences(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  if (!(await fetchContentOutline(campaignId)).some((row) => row.kind === 'quest' && mayHaveAudience(row))) return 0;
  const [quests, recipients] = await Promise.all([loadQuests(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity)]);
  return reconcileQuests(campaignId, quests, recipients, keys, identity);
}

/** Whether the row its readers have names something hidden */
function exposes(quest: OpenQuest, visibilityOf: VisibilityOf): boolean {
  const { hidden } = splitQuestLinks(quest.payload, quest.stored, visibilityOf);
  const items = splitQuestItems(quest.items, objectiveIds(quest.payload, quest.secret?.payload.objectives ?? []), quest.stored.items, visibilityOf);
  return (hidden !== undefined && namesHidden(quest.stored, hidden)) || saysHidden(quest.stored.items, items.hidden);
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
      const wrong =
        quest.handle.withheld ||
        isScattered(quest.secret) ||
        JSON.stringify([items.open, items.hidden]) !== JSON.stringify([quest.stored.items, itemSecretsOf(quest.secret?.payload ?? {})]) ||
        JSON.stringify([open, hidden]) !== JSON.stringify([links, quest.secret?.payload.links]);
      return wrong && isDue(questRows(quest), quest.handle, exposes(quest, visibilityOf));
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
        return playersRead(quest.handle) && exposes(quest, (id) => fresh.get(id)) ? [quest.payload.title] : [];
      }),
    );
    const recipients = await fetchWikiRecipients(campaignId, identity);
    for (const quest of wrong) {
      try {
        if (await leavesAlone(questRows(quest), quest.handle, 'hide')) continue;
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

/** Storing would sign what no DM vouched for, so nothing of such a quest is handed out */
function onlyConfirmed(quest: OpenQuest): void {
  if (!questRows(quest).every(mayUse)) throw new Error('quest-unconfirmed');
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
    onlyConfirmed(quest);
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
    onlyConfirmed(stored);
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
    // One nobody stands for starts nothing; the acceptance waits until a DM has confirmed the quest
    if (!quest || quest.payload.status !== 'offered' || !questRows(quest).every(mayUse)) continue;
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
