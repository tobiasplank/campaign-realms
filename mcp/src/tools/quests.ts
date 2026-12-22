/**
 * Quest tools (plan 20261215_plan_claude_mcp_server.md, M2): DM roles list
 * and read quests and create new ones from the user's documents. The
 * assistant only ever writes drafts: a draft is stored for DM roles alone
 * until a DM releases it in the app, so nothing the model writes reaches the
 * players unseen. Saving goes through the quests' own `saveQuest`.
 */
import type { Tool, ToolResult } from '../protocol';
import { AI_PROPERTY, aiArg, CAMPAIGN_PROPERTY, campaignArg, choice, count, InputError, only, optionalId, text, textList } from '../input';
import type { AiStage } from '../../../src/lib/campaignContent/aiMark';
import { isUuid, type PlainObject } from '../../../src/lib/validate';
import type { OpenCampaign } from '../session';
import { emptyReward, parseQuest, QUEST_LIMITS, type QuestInvolved, type QuestObjective, type QuestPayload } from '../../../src/lib/quests/quest';
import { fetchQuestRecipients, loadQuests, saveQuest, type OpenQuest } from '../../../src/lib/quests';
import { loadWorldNodes, type WorldNode } from '../../../src/lib/world';
import { uuidV7 } from '../../../src/lib/crypto/campaignContent';
import { explain, requireDm, requireModule, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

export function describeQuests(quests: readonly OpenQuest[]): string {
  return quests
    .map((quest) => `- ${quest.id} [${quest.payload.status}${quest.visibility === 'gm' ? ', DM only' : ''}] "${quest.payload.title}"${quest.payload.summary ? `: ${quest.payload.summary}` : ''}`)
    .join('\n');
}

export function questText(quest: OpenQuest): string {
  const { payload } = quest;
  const lines = [`# ${payload.title} [${payload.status}]`];
  if (payload.endNote) lines.push('', `How it ended: ${payload.endNote}`);
  if (payload.summary) lines.push('', payload.summary);
  if (payload.origin.worldId || payload.origin.text) lines.push('', `Origin: ${payload.origin.worldId ? `@[world:${payload.origin.worldId}]` : payload.origin.text}`);
  if (payload.text) lines.push('', payload.text);
  if (payload.objectives.length) lines.push('', 'Objectives:', ...payload.objectives.map((objective) => `- [${objective.state}] ${objective.text}`));
  const secret = quest.secret?.payload;
  if (secret?.objectives.length) lines.push('', 'Hidden objectives (DM only):', ...secret.objectives.map((objective) => `- [${objective.state}] ${objective.text}`));
  if (payload.reward.xp || payload.reward.text) lines.push('', `Reward: ${[payload.reward.xp ? `${payload.reward.xp} XP` : '', payload.reward.text].filter(Boolean).join('; ')}`);
  if (secret?.notes) lines.push('', 'DM notes:', secret.notes);
  return lines.join('\n');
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
  if (!ids.every((id) => isUuid(id))) throw new InputError(`"${key}" must list ids from world_list or world_create.`);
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

/** Saves a new quest draft (DM roles and module checked); world ids must be in `nodes` */
export async function createQuestDraft(open: OpenCampaign, nodes: readonly WorldNode[], args: QuestArgs, stage: AiStage = 'generated'): Promise<string> {
  if (args.originId && !nodes.some((node) => node.id === args.originId)) throw new Error('originId is not in the world register. Use world_list or world_create.');
  const helping = involvedOf(args.supporters, nodes, 'support');
  const against = involvedOf(args.rivals, nodes, 'rival');
  if (!helping || !against) throw new Error('An involved id is not in the world register. Use world_list or world_create.');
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
            structured: { quests: quests.map((quest) => ({ id: quest.id, title: quest.payload.title, status: quest.payload.status, summary: quest.payload.summary })) },
          };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'quest_read',
      title: 'Read a quest',
      description: 'Returns a quest with text, objectives, reward and the DM notes and hidden objectives (DM roles).',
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
          return { text: questText(quest), structured: { id: quest.id, status: quest.payload.status } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'quest_create',
      title: 'Create a quest draft',
      description:
        'Creates a quest as a draft (DM roles). Drafts stay DM-only until a DM releases them in the app, so put what the players may learn into summary, text and objectives, and secrets into dmNotes and hiddenObjectives. Mention world register nodes in the text as @[world:<id>]; create missing places, organizations and persons with world_create first. originId names who gave the quest; involvedIds lists further nodes involved.',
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
          return { text: `Created quest draft ${id} "${args.title}". A DM releases it to the players in the app.`, structured: { id, status: 'draft' } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
