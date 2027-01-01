/**
 * Quest tools (plan 20261215_plan_claude_mcp_server.md, M2): DM roles list
 * and read quests and create new ones from the user's documents. The
 * assistant only ever writes drafts: a draft is stored for DM roles alone
 * until a DM releases it in the app, so nothing the model writes reaches the
 * players unseen. Saving goes through the quests' own `saveQuest`.
 * `quest_update` (plan 20261222_plan_assistant_gaps.md, step 5) changes only
 * what DM roles read (notes, hidden objectives) and who is involved; status,
 * release and the players' texts stay. It leaves the AI mark alone: the tag
 * stands beside the players' text, which it doesn't touch.
 */
import type { Tool, ToolResult } from '../protocol';
import { AI_PROPERTY, aiArg, CAMPAIGN_PROPERTY, campaignArg, choice, count, InputError, only, optionalId, text, textList } from '../input';
import type { AiStage } from '../../../src/lib/campaignContent/aiMark';
import { isUuid, type PlainObject } from '../../../src/lib/validate';
import type { OpenCampaign } from '../session';
import { emptyReward, isReleased, parseQuest, QUEST_LIMITS, type QuestInvolved, type QuestObjective, type QuestPayload } from '../../../src/lib/quests/quest';
import { fetchQuestRecipients, loadQuests, questRows, questShare, saveQuest, type OpenQuest } from '../../../src/lib/quests';
import { loadWorldNodes, type WorldNode } from '../../../src/lib/world';
import { uuidV7 } from '../../../src/lib/crypto/campaignContent';
import { HIDDEN_LINK } from '../../../src/lib/world/links';
import { framed } from '../limits';
import { originHint, originTag, requireConfirmed } from '../origin';
import { explain, requireDm, requireModule, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

export function describeQuests(quests: readonly OpenQuest[]): string {
  return quests
    .map((quest) => `- ${quest.id} [${quest.payload.status}${quest.visibility === 'gm' ? ', DM only' : ''}] "${quest.payload.title}"${quest.payload.summary ? `: ${quest.payload.summary}` : ''}${originTag(...questRows(quest))}`)
    .join('\n');
}

export function questText(quest: OpenQuest): string {
  const { payload } = quest;
  const lines = [`# ${payload.title} [${payload.status}]`];
  if (payload.endNote) lines.push('', `How it ended: ${payload.endNote}`);
  if (payload.summary) lines.push('', payload.summary);
  const origin = payload.origin.worldId === HIDDEN_LINK ? 'a place, organization or person the reader does not know' : payload.origin.worldId ? `@[world:${payload.origin.worldId}]` : payload.origin.text;
  if (origin) lines.push('', `Origin: ${origin}`);
  const involved = (role: QuestInvolved['role']) => payload.involved.filter((entry) => entry.role === role).map((entry) => `${entry.name}${entry.ref ? ` [${entry.ref}]` : ''}`).join(', ');
  if (involved('support')) lines.push('', `Involved: ${involved('support')}`);
  if (involved('rival')) lines.push('', `Rivals: ${involved('rival')}`);
  if (payload.text) lines.push('', payload.text);
  if (payload.objectives.length) lines.push('', 'Objectives:', ...payload.objectives.map((objective) => `- [${objective.state}] ${objective.text}`));
  const secret = quest.secret?.payload;
  if (secret?.objectives.length) lines.push('', 'Hidden objectives (DM only):', ...secret.objectives.map((objective) => `- [${objective.state}] ${objective.text}`));
  if (payload.reward.xp || payload.reward.text) lines.push('', `Reward: ${[payload.reward.xp ? `${payload.reward.xp} XP` : '', payload.reward.text].filter(Boolean).join('; ')}`);
  if (secret?.notes) lines.push('', 'DM notes:', secret.notes);
  if (quest.secret?.kept) lines.push('', 'More DM notes, hidden objectives or links are stored that have no room here; they appear once the DM notes are shorter.');
  return lines.join('\n') + originHint(...questRows(quest));
}

const objectivesOf = (texts: readonly string[]): QuestObjective[] => texts.map((objective) => ({ id: uuidV7(), text: objective, state: 'open' }));

/** World nodes as involved entries; null when an id is not in the register */
export function involvedOf(ids: readonly string[], nodes: readonly WorldNode[], role: QuestInvolved['role']): QuestInvolved[] | null {
  const result: QuestInvolved[] = [];
  for (const id of ids) {
    const node = nodes.find((entry) => entry.id === id);
    if (!node) return null;
    result.push({ ref: `world:${node.id}`, name: node.payload.title.slice(0, QUEST_LIMITS.name), role });
  }
  return result;
}

function worldIds(list: readonly string[], key: string): string[] {
  const ids = list.map((value) => value.toLowerCase());
  if (!ids.every((id) => isUuid(id))) throw new InputError(`"${key}" must list ids from world_list or world_save.`);
  return [...new Set(ids)];
}

export const QUEST_ARG_KEYS = ['title', 'summary', 'text', 'originId', 'originText', 'involvedIds', 'rivalIds', 'objectives', 'hiddenObjectives', 'rewardXp', 'rewardText', 'kind', 'category', 'dmNotes', 'ai'] as const;

export const QUEST_PROPERTIES = {
  title: { type: 'string', maxLength: QUEST_LIMITS.title },
  summary: { type: 'string', maxLength: QUEST_LIMITS.summary, description: 'One or two sentences the players see in the list.' },
  text: { type: 'string', maxLength: QUEST_LIMITS.text, description: 'The quest as the players learn it; plain text with paragraphs and @[world:<id>] mentions.' },
  originId: { type: 'string', description: 'World node (person, organization, place) that gives the quest.' },
  originText: { type: 'string', maxLength: QUEST_LIMITS.originText, description: 'Who gives the quest when it is no world node.' },
  involvedIds: { type: 'array', items: { type: 'string' }, maxItems: QUEST_LIMITS.involved, description: 'Further world nodes involved (supporters).' },
  rivalIds: { type: 'array', items: { type: 'string' }, maxItems: QUEST_LIMITS.involved, description: 'World nodes working against the party.' },
  objectives: { type: 'array', items: { type: 'string', maxLength: QUEST_LIMITS.objective }, maxItems: QUEST_LIMITS.objectives },
  hiddenObjectives: { type: 'array', items: { type: 'string', maxLength: QUEST_LIMITS.objective }, maxItems: QUEST_LIMITS.objectives, description: 'Objectives only DM roles see.' },
  rewardXp: { type: 'integer', minimum: 0, maximum: QUEST_LIMITS.xp },
  rewardText: { type: 'string', maxLength: QUEST_LIMITS.rewardText, description: 'Reward in words (coins, items, favours); a DM sets exact coins and items in the app.' },
  kind: { type: 'string', enum: ['party', 'single'], description: 'party: for an adventuring party (default); single: for one character.' },
  category: { type: 'string', enum: ['main', 'side'], description: 'Main or side quest (default main).' },
  dmNotes: { type: 'string', maxLength: QUEST_LIMITS.notes, description: 'Secrets, background and plans only DM roles read.' },
  ...AI_PROPERTY,
} as const;

export interface QuestArgs {
  title: string;
  summary: string;
  text: string;
  originId: string | null;
  originText: string;
  supporters: string[];
  rivals: string[];
  objectives: string[];
  hidden: string[];
  xp: number;
  rewardText: string;
  kind: 'party' | 'single';
  category: 'main' | 'side';
  notes: string;
  /** Undefined: the caller's default stage */
  ai?: AiStage;
}

export function parseQuestArgs(input: PlainObject): QuestArgs {
  const args: QuestArgs = {
    title: text(input, 'title', QUEST_LIMITS.title),
    summary: text(input, 'summary', QUEST_LIMITS.summary, false),
    text: text(input, 'text', QUEST_LIMITS.text, false),
    originId: optionalId(input, 'originId'),
    originText: text(input, 'originText', QUEST_LIMITS.originText, false),
    supporters: worldIds(textList(input, 'involvedIds', QUEST_LIMITS.involved, 36), 'involvedIds'),
    rivals: worldIds(textList(input, 'rivalIds', QUEST_LIMITS.involved, 36), 'rivalIds'),
    objectives: textList(input, 'objectives', QUEST_LIMITS.objectives, QUEST_LIMITS.objective),
    hidden: textList(input, 'hiddenObjectives', QUEST_LIMITS.objectives, QUEST_LIMITS.objective),
    xp: count(input, 'rewardXp', QUEST_LIMITS.xp),
    rewardText: text(input, 'rewardText', QUEST_LIMITS.rewardText, false),
    kind: choice(input, 'kind', ['party', 'single'] as const, 'party'),
    category: choice(input, 'category', ['main', 'side'] as const, 'main'),
    notes: text(input, 'dmNotes', QUEST_LIMITS.notes, false),
    ...(input.ai !== undefined ? { ai: aiArg(input) } : {}),
  };
  if (args.supporters.length + args.rivals.length > QUEST_LIMITS.involved) throw new InputError(`At most ${QUEST_LIMITS.involved} involved entries.`);
  return args;
}

export interface QuestUpdate {
  notes?: string;
  appendNotes?: string;
  hidden?: string[];
  supporters?: string[];
  rivals?: string[];
}

/** Fields of a quest the players read: changed by a DM in the app */
const APP_ONLY = Object.fromEntries(['status', 'title', 'summary', 'text', 'objectives', 'rewardText', 'originId', 'category', 'kind'].map((key) => [key, 'players read it; a DM changes it in the app (Quests).']));

export function parseQuestUpdate(input: PlainObject): QuestUpdate {
  const update: QuestUpdate = {
    ...(input.dmNotes === undefined ? {} : { notes: text(input, 'dmNotes', QUEST_LIMITS.notes, false) }),
    ...(input.appendDmNotes === undefined ? {} : { appendNotes: text(input, 'appendDmNotes', QUEST_LIMITS.notes) }),
    ...(input.hiddenObjectives === undefined ? {} : { hidden: textList(input, 'hiddenObjectives', QUEST_LIMITS.objectives, QUEST_LIMITS.objective) }),
    ...(input.involvedIds === undefined ? {} : { supporters: worldIds(textList(input, 'involvedIds', QUEST_LIMITS.involved, 36), 'involvedIds') }),
    ...(input.rivalIds === undefined ? {} : { rivals: worldIds(textList(input, 'rivalIds', QUEST_LIMITS.involved, 36), 'rivalIds') }),
  };
  if (Object.keys(update).length === 0) throw new InputError('Name what changes: "dmNotes", "appendDmNotes", "hiddenObjectives", "involvedIds" or "rivalIds".');
  if (update.notes !== undefined && update.appendNotes !== undefined) throw new InputError('Give either "dmNotes" (the whole text anew) or "appendDmNotes" (added below).');
  return update;
}

/**
 * Notes, hidden objectives and involved entries after the update. Objectives
 * that stay keep their id and state; parties and free names stay involved,
 * since the lists name world nodes only.
 */
export function updatedQuest(quest: OpenQuest, update: QuestUpdate, nodes: readonly WorldNode[]): { notes: string; hidden: QuestObjective[]; involved: QuestInvolved[] } {
  const secret = quest.secret?.payload;
  const stored = secret?.notes ?? '';
  const notes = update.notes ?? (update.appendNotes ? [stored, update.appendNotes].filter(Boolean).join('\n\n') : stored);
  if (notes.length > QUEST_LIMITS.notes) throw new InputError(`The DM notes would be longer than ${QUEST_LIMITS.notes} characters. Put longer material into a planning entry.`);
  const former = [...(secret?.objectives ?? [])];
  const hidden = update.hidden
    ? update.hidden.map((objective) => {
        const at = former.findIndex((entry) => entry.text === objective);
        return at >= 0 ? former.splice(at, 1)[0] : objectivesOf([objective])[0];
      })
    : former;
  let involved = quest.payload.involved;
  for (const [ids, role] of [[update.supporters, 'support'], [update.rivals, 'rival']] as const) {
    if (!ids) continue;
    const named = involvedOf(ids, nodes, role);
    if (!named) throw new InputError('An involved id is not in the world register. Use world_list or world_save.');
    // A node changes sides instead of standing on both
    involved = [...involved.filter((entry) => !(entry.role === role && entry.ref?.startsWith('world:')) && !named.some((other) => other.ref === entry.ref)), ...named];
  }
  if (involved.length > QUEST_LIMITS.involved) throw new InputError(`At most ${QUEST_LIMITS.involved} involved entries.`);
  if (isReleased(quest.payload, quest.visibility)) {
    const before = new Set(quest.payload.involved.map((entry) => entry.ref));
    const unknown = involved.filter((entry) => !before.has(entry.ref) && nodes.some((node) => entry.ref === `world:${node.id}` && node.visibility !== 'party'));
    if (unknown.length > 0) throw new InputError(`This quest is released, so players would read the names of entries they do not know yet: ${unknown.map((entry) => entry.name).join(', ')}. Name them in the DM notes instead, or a DM makes them visible in the world register first.`);
  }
  return { notes, hidden, involved };
}

/** Saves a new quest draft (DM roles and module checked); world ids must be in `nodes` */
export async function createQuestDraft(open: OpenCampaign, nodes: readonly WorldNode[], args: QuestArgs, stage: AiStage = 'generated'): Promise<string> {
  if (args.originId && !nodes.some((node) => node.id === args.originId)) throw new Error('originId is not in the world register. Use world_list or world_save.');
  const helping = involvedOf(args.supporters, nodes, 'support');
  const against = involvedOf(args.rivals, nodes, 'rival');
  if (!helping || !against) throw new Error('An involved id is not in the world register. Use world_list or world_save.');
  const draft: QuestPayload = {
    v: 1,
    title: args.title,
    summary: args.summary,
    text: args.text,
    status: 'draft',
    origin: { worldId: args.originId, text: args.originId ? '' : args.originText },
    contractors: { parties: [], characters: [] },
    involved: [...helping, ...against],
    objectives: objectivesOf(args.objectives),
    reward: { ...emptyReward(), xp: args.xp, text: args.rewardText },
    deadline: null,
    kind: args.kind,
    category: args.category,
    ai: args.ai ?? stage,
  };
  const payload = parseQuest(draft);
  if (!payload) throw new Error('The quest does not fit the quest format.');
  const recipients = await fetchQuestRecipients(open.summary.id, open.identity);
  return saveQuest(
    { campaignId: open.summary.id, id: uuidV7(), payload, visibility: 'party', notes: args.notes, hiddenObjectives: objectivesOf(args.hidden), previous: null },
    recipients,
    open.keys,
    open.identity,
  );
}

export function questTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'quest_list',
      title: 'List quests',
      description: 'Lists the quests of a campaign with id, status and summary (DM roles). Drafts are stored for DM roles only until released in the app.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, query: { type: 'string' } }, required: ['campaign'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'query']);
        const publicId = campaignArg(input);
        const words = text(input, 'query', 200, false).toLowerCase().split(/\s+/).filter(Boolean);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          requireModule(open, 'quests');
          const quests = (await loadQuests(open.summary.id, open.keys, open.identity)).filter((quest) =>
            words.every((word) => `${quest.payload.title} ${quest.payload.summary} ${quest.payload.text}`.toLowerCase().includes(word)),
          );
          return {
            text: quests.length ? describeQuests(quests) : 'No matching quests.',
          };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'quest_read',
      title: 'Read a quest',
      description: 'Returns a quest with text, objectives, who is involved, reward and the DM notes and hidden objectives (DM roles).',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, id: { type: 'string' } }, required: ['campaign', 'id'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'id']);
        const publicId = campaignArg(input);
        const id = optionalId(input, 'id');
        try {
          const open = await session.open(publicId);
          requireDm(open);
          requireModule(open, 'quests');
          const quest = (await loadQuests(open.summary.id, open.keys, open.identity)).find((entry) => entry.id === id);
          if (!quest) return fail('No quest with this id. Use quest_list.');
          return { text: questText(quest) };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'quest_create',
      title: 'Create a quest draft',
      description:
        'Creates a new quest as a draft (DM roles); an existing quest is extended with quest_update instead. Drafts stay DM-only until a DM releases them in the app, so put what the players may learn into summary, text and objectives, and secrets into dmNotes and hiddenObjectives. Mention world register nodes in the text as @[world:<id>]; create missing places, organizations and persons with world_save first. originId names who gave the quest; involvedIds lists further nodes involved.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, ...QUEST_PROPERTIES }, required: ['campaign', 'title'], additionalProperties: false },
      async call(input) {
        only(input, ['campaign', ...QUEST_ARG_KEYS]);
        const publicId = campaignArg(input);
        const args = parseQuestArgs(input);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          requireModule(open, 'quests');
          const nodes = await loadWorldNodes(open.summary.id, open.keys, open.identity);
          const id = await createQuestDraft(open, nodes, args);
          return { text: `Created quest draft ${id} "${args.title}". A DM releases it to the players in the app.` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'quest_update',
      title: 'Add to a quest',
      description:
        'DM roles: changes the DM notes, the hidden objectives and who is involved of an existing quest, whatever its status. Status, release, title, summary, text, objectives and reward the players read stay as they are and are changed in the app. Every field named replaces the stored value whole, except appendDmNotes, which adds below the notes; fields left out stay. Read the quest first (quest_read). Players of a released quest see who is involved at once, so put secret connections into the DM notes.',
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          id: { type: 'string', description: 'Id from quest_list.' },
          dmNotes: { type: 'string', maxLength: QUEST_LIMITS.notes, description: 'The whole new text of the DM notes.' },
          appendDmNotes: { type: 'string', maxLength: QUEST_LIMITS.notes, description: 'A text added below the DM notes; not together with dmNotes.' },
          hiddenObjectives: { ...QUEST_PROPERTIES.hiddenObjectives, description: 'The whole list of objectives only DM roles see; ones that stay word for word keep whether they are done.' },
          involvedIds: { ...QUEST_PROPERTIES.involvedIds, description: 'All world nodes that support the quest; an empty list takes them away. Parties and free names set in the app stay.' },
          rivalIds: { ...QUEST_PROPERTIES.rivalIds, description: 'All world nodes working against the party; an empty list takes them away.' },
        },
        required: ['campaign', 'id'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'id', 'dmNotes', 'appendDmNotes', 'hiddenObjectives', 'involvedIds', 'rivalIds'], APP_ONLY);
        const publicId = campaignArg(input);
        const id = optionalId(input, 'id');
        if (!id) throw new InputError('"id" must be a quest id from quest_list.');
        const update = parseQuestUpdate(input);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          requireModule(open, 'quests');
          const quest = (await loadQuests(open.summary.id, open.keys, open.identity)).find((entry) => entry.id === id);
          if (!quest) return fail('No quest with this id. Use quest_list.');
          requireConfirmed(...questRows(quest));
          const nodes = update.supporters || update.rivals ? await loadWorldNodes(open.summary.id, open.keys, open.identity) : [];
          const next = updatedQuest(quest, update, nodes);
          const stored = quest.secret?.payload;
          if (stored && !next.notes && next.hidden.length === 0 && (stored.notes || stored.objectives.length > 0)) return fail('Nothing was written: this would delete all DM notes and hidden objectives of the quest. Deleting stays in the app; name at least one note or objective.');
          const payload = parseQuest({ ...quest.payload, involved: next.involved });
          if (!payload) return fail('The quest does not fit the quest format.');
          await saveQuest(
            { campaignId: open.summary.id, id: quest.id, payload, visibility: questShare(quest), notes: next.notes, hiddenObjectives: next.hidden, previous: quest },
            await fetchQuestRecipients(open.summary.id, open.identity),
            open.keys,
            open.identity,
          );
          const replaced = [
            ...(update.notes !== undefined && stored?.notes && stored.notes !== next.notes ? [`Replaced DM notes:\n${stored.notes}`] : []),
            ...(update.hidden && stored?.objectives.some((objective) => !next.hidden.includes(objective)) ? [`Replaced hidden objectives:\n${stored.objectives.map((objective) => `- ${objective.text}`).join('\n')}`] : []),
          ];
          return { text: `Changed quest ${quest.id}; its status (${payload.status}) and the players' texts stay as they were.${replaced.length ? `\n${framed(replaced.join('\n\n'))}` : ''}` };
        } catch (err) {
          return fail(err instanceof InputError ? err.message : explain(err));
        }
      },
    },
  ];
}
