/**
 * Chat and dice stream for the assistant (plan
 * 20261215_plan_claude_mcp_server.md, MCP surface "Dice and chat", reading
 * part): the latest chat messages and rolls of a campaign in time order, as
 * the session cockpit shows them (`loadChat`, `loadRolls`, `rollLine`), so a
 * member can have a session summarized into the journal. Reading only:
 * sending chat messages and rolling in the member's name are not tools.
 */
import type { Tool, ToolResult } from '../protocol';
import { CAMPAIGN_PROPERTY, campaignArg, choice, count, InputError, only, text } from '../input';
import { loadTranslations, type Locale } from '../../../src/i18n';
import type { TranslationDictionary } from '../../../src/i18n/en';
import { CHAT_STREAM_LIMIT, loadChat, type ChatEntry } from '../../../src/lib/campaign/chat';
import { loadRolls, showsInStream, type StreamRoll } from '../../../src/lib/campaign/rollStream';
import { rollLine } from '../../../src/components/campaign/streams/rollLine';
import type { PlainObject } from '../../../src/lib/validate';
import { explain, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

const STREAMS = ['both', 'chat', 'rolls'] as const;
const LIMIT_DEFAULT = 50;

export interface StreamLine {
  at: string;
  text: string;
}

export const chatLine = (entry: ChatEntry): StreamLine => ({ at: entry.createdAt, text: `${entry.senderName}: ${entry.text}` });

export function rollStreamLine(roll: StreamRoll, dictionary: TranslationDictionary): StreamLine {
  const line = rollLine(roll, dictionary);
  const parts = [line.title, line.detail, line.result === null ? null : `= ${line.result}`].filter((part): part is string => part !== null);
  const who = roll.characterName ? `${roll.characterName} (${roll.senderName})` : roll.senderName;
  return { at: roll.createdAt, text: `${who} rolls: ${parts.join(' ')}` };
}

/** Lines after `since`, oldest first, at most the newest `limit` */
export function streamText(lines: readonly StreamLine[], since: string | null, limit: number): string {
  const shown = lines
    .filter((line) => !since || line.at >= since)
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-limit);
  return shown.length ? shown.map((line) => `[${line.at.slice(0, 16).replace('T', ' ')}] ${line.text}`).join('\n') : 'No messages or rolls in this time.';
}

/** An ISO date or date and time; null when missing */
export function sinceArg(input: PlainObject): string | null {
  const value = text(input, 'since', 40, false);
  if (!value) return null;
  const time = Date.parse(value);
  if (!/^\d{4}-\d{2}-\d{2}/.test(value) || Number.isNaN(time)) throw new InputError('"since" must be a date like 2026-12-16 or a time like 2026-12-16T18:00:00Z.');
  return new Date(time).toISOString();
}

export function streamTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'chat_read',
      title: 'Read chat and rolls',
      description: `Reads the campaign's latest chat messages and dice rolls in time order, as the session cockpit shows them (the server keeps the newest ${CHAT_STREAM_LIMIT} of each, within the campaign's retention). Use it to summarize a session; times are UTC.`,
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          stream: { type: 'string', enum: [...STREAMS], description: 'Default both.' },
          since: { type: 'string', description: 'Only from this date or time on (ISO, e.g. 2026-12-16 or 2026-12-16T18:00:00Z).' },
          limit: { type: 'integer', minimum: 1, maximum: CHAT_STREAM_LIMIT * 2, description: `Newest lines, default ${LIMIT_DEFAULT}.` },
          language: { type: 'string', enum: ['en', 'de'], description: 'Language of the roll descriptions. Default en.' },
        },
        required: ['campaign'],
        additionalProperties: false,
      },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'stream', 'since', 'limit', 'language']);
        const publicId = campaignArg(input);
        const stream = choice(input, 'stream', STREAMS, 'both');
        const since = sinceArg(input);
        const limit = input.limit === undefined ? LIMIT_DEFAULT : Math.max(1, count(input, 'limit', CHAT_STREAM_LIMIT * 2));
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        try {
          const open = await session.open(publicId);
          const [chat, rolls, dictionary] = await Promise.all([
            stream === 'rolls' ? [] : loadChat(open.summary.id, open.identity),
            stream === 'chat' ? [] : loadRolls(open.summary.id, open.identity),
            loadTranslations(lang),
          ]);
          const lines = [...chat.map(chatLine), ...rolls.filter(showsInStream).map((roll) => rollStreamLine(roll, dictionary))];
          return { text: streamText(lines, since, limit) };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
