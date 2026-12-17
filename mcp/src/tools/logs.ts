/**
 * The campaign log for the assistant (plan 20261215_plan_claude_mcp_server.md,
 * MCP surface "Logs"): who changed what and when, read through `loadLogPage`
 * with the log page's filters and phrased by `logText` exactly as the log
 * page phrases it, with the names the member can open (characters, NPCs,
 * codex, quest, shop and encounter titles, loaded only when entries need
 * them). Reading only; entries are written by the database.
 */
import type { Tool, ToolResult } from '../protocol';
import { CAMPAIGN_PROPERTY, campaignArg, choice, count, InputError, only } from '../input';
import { loadTranslations, type Locale } from '../../../src/i18n';
import type { TranslationDictionary } from '../../../src/i18n/en';
import { DEFAULT_LOG_FILTER, LOG_CATEGORIES, LOG_MAX_OFFSET, LOG_SEVERITIES, loadLogPage, logText, type LogCategory, type LogEntry, type LogNames, type LogSeverity } from '../../../src/lib/campaign/logs';
import { characterNames } from '../../../src/lib/campaign/characterCards';
import { fetchCampaignPlayers } from '../../../src/lib/characters/client';
import { npcNames } from '../../../src/lib/npcs/client';
import { loadWikiTitles } from '../../../src/lib/wiki/titles';
import { loadQuestTitles } from '../../../src/lib/quests';
import { loadShopNames } from '../../../src/lib/shops';
import { loadEncounterTitles } from '../../../src/lib/encounters/titles';
import { formatMessage } from '../../../src/lib/ui/format';
import type { OpenCampaign } from '../session';
import type { PlainObject } from '../../../src/lib/validate';
import { explain, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

/** A list of allowed words; missing gives an empty list (no filter) */
export function wordList<T extends string>(input: PlainObject, key: string, allowed: readonly T[]): T[] {
  const value = input[key];
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((item): item is T => typeof item === 'string' && (allowed as readonly string[]).includes(item))) throw new InputError(`"${key}" must be a list of: ${allowed.join(', ')}.`);
  return [...new Set(value)];
}

/** One line per entry: time, severity, the log's sentence and its details */
export function logLines(entries: readonly LogEntry[], t: TranslationDictionary['campaignLogs'], names: LogNames): string {
  return entries
    .map((entry) => {
      const details = entry.details;
      const extra = [
        details?.level ? formatMessage(t.details.level, details.level) : null,
        details?.companions ? formatMessage(t.details.companions, details.companions) : null,
        ...(details?.changes ?? []).map((change) => [change.slot, change.added.length ? formatMessage(t.details.added, { names: change.added.join(', ') }) : null, change.removed.length ? formatMessage(t.details.removed, { names: change.removed.join(', ') }) : null].filter(Boolean).join(' ')),
        details?.issues?.length ? `${t.details.issues}: ${details.issues.join('; ')}` : null,
      ].filter((part): part is string => !!part);
      return `- [${entry.createdAt.slice(0, 16).replace('T', ' ')}] ${entry.severity} ${entry.category}: ${logText(entry, t, names)}${extra.length ? ` (${extra.join(' | ')})` : ''}`;
    })
    .join('\n');
}

/** The names the entries need, loaded once per call; what fails stays unknown */
async function namesFor(open: OpenCampaign, entries: readonly LogEntry[], people: Record<string, string>): Promise<LogNames> {
  const id = open.summary.id;
  const modules = open.summary.modules;
  const needs = (category: LogCategory) => entries.some((entry) => entry.contentId !== null && entry.category === category);
  const quiet = <T>(promise: Promise<T>, fallback: T) => promise.catch(() => fallback);
  const none = new Map<string, string>();
  const [characters, npcs, wikiTitles, questTitles, shopNames, encounterTitles] = await Promise.all([
    entries.some((entry) => entry.characterId !== null) ? quiet(fetchCampaignPlayers(id).then(({ records }) => characterNames(id, records, open.identity)), none) : none,
    entries.some((entry) => entry.characterId !== null) ? quiet(npcNames(id, open.keys, open.identity), none) : none,
    modules.codex && needs('wiki') ? quiet(loadWikiTitles(id, open.identity), none) : none,
    needs('quest') ? quiet(loadQuestTitles(id, open.identity), none) : none,
    needs('shop') ? quiet(loadShopNames(id, open.identity), none) : none,
    entries.some((entry) => entry.encounterId !== null) ? quiet(loadEncounterTitles(id, open.identity), none) : none,
  ]);
  return { people, characters: new Map([...npcs, ...characters]), wikiTitles, questTitles, shopNames, encounterTitles };
}

export function logTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'log_read',
      title: 'Read the campaign log',
      description: 'Reads the campaign log as the log page shows it to the member, newest first: who changed characters, approvals, memberships, inventory, quests, shops, encounters, the journal and the codex, and when (UTC). Filter by severity and category; page with offset (50 entries a page).',
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          severities: { type: 'array', items: { type: 'string', enum: [...LOG_SEVERITIES] } },
          categories: { type: 'array', items: { type: 'string', enum: [...LOG_CATEGORIES] } },
          offset: { type: 'integer', minimum: 0, maximum: LOG_MAX_OFFSET },
          language: { type: 'string', enum: ['en', 'de'], description: 'Default en.' },
        },
        required: ['campaign'],
        additionalProperties: false,
      },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'severities', 'categories', 'offset', 'language']);
        const publicId = campaignArg(input);
        const severities: LogSeverity[] = wordList(input, 'severities', LOG_SEVERITIES);
        const categories: LogCategory[] = wordList(input, 'categories', LOG_CATEGORIES);
        const offset = count(input, 'offset', LOG_MAX_OFFSET);
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        try {
          const open = await session.open(publicId);
          const [page, dictionary] = await Promise.all([loadLogPage(open.summary.id, open.identity, { ...DEFAULT_LOG_FILTER, severities, categories }, offset), loadTranslations(lang)]);
          if (!page.entries.length) return { text: offset ? 'No more entries.' : 'No log entries match.' };
          const names = await namesFor(open, page.entries, page.people);
          const more = page.hasMore ? `\n\nMore entries: call again with offset ${offset + page.entries.length}.` : '';
          return { text: `${logLines(page.entries, dictionary.campaignLogs, names)}${more}` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
