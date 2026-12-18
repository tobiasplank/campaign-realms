/**
 * Journal tools (plan 20261215_plan_claude_mcp_server.md, focus of
 * 2026-12-15: extend notes, create own notes, move diaries in): list and
 * read party and private entries, write new ones, append to existing ones
 * add quick notes as the cockpit does (`addQuickNote`), list the played
 * sessions and write a session's report (DM roles, one per session, as the
 * journal's "Add report" does). Saving goes
 * through the journal's own store (`savePartyEntry`, `savePrivateEntry`);
 * texts keep `@[world:<id>]` mentions as they are.
 */
import type { Tool, ToolResult } from '../protocol';
import { AI_PROPERTY, aiArg, CAMPAIGN_PROPERTY, campaignArg, choice, only, optionalId, text } from '../input';
import { nextAiStage, type AiStage } from '../../../src/lib/campaignContent/aiMark';
import { JOURNAL_LIMITS, QUICK_NOTE_MAX, parseJournalEntry, parseJournalPrivate, type JournalEntryPayload, type JournalPrivatePayload } from '../../../src/lib/journal/entry';
import { addQuickNote, fetchJournalState, JournalError, loadPartyJournal, openPrivateEntries, savePartyEntry, savePrivateEntry, type OpenJournalEntry, type OpenPrivateEntry, type QuickNotesTitles } from '../../../src/lib/journal/store';
import { loadTranslations, type Locale } from '../../../src/i18n';
import { formatMessage } from '../../../src/lib/ui/format';
import type { OpenCampaign } from '../session';
import type { PlainObject } from '../../../src/lib/validate';
import { explain, requireDm, requireModule, type ToolContext } from './context';
import type { JournalSessionRow } from '../../../src/pages/api/campaigns/[id]/journal';

export interface JournalItem {
  id: string;
  scope: 'party' | 'private';
  title: string;
  text: string;
  createdAt: string;
}

const excerpt = (value: string, max = 160): string => (value.length > max ? `${value.slice(0, max).trimEnd()}...` : value);

async function loadJournal(open: OpenCampaign): Promise<{ party: OpenJournalEntry[]; own: OpenPrivateEntry[] }> {
  const [party, state] = await Promise.all([loadPartyJournal(open.summary.id, open.keys, open.identity), fetchJournalState(open.summary.id)]);
  const own = await openPrivateEntries(open.summary.id, state.entries, open.identity);
  // Quick notes of the cockpit are private entries too; they stay in the list
  return { party: party.entries, own: own.entries };
}

export function journalItems(party: readonly OpenJournalEntry[], own: readonly OpenPrivateEntry[]): JournalItem[] {
  return [
    ...party.map((entry) => ({ id: entry.id, scope: 'party' as const, title: entry.payload.title, text: entry.payload.text, createdAt: entry.record.createdAt })),
    ...own.map((entry) => ({ id: entry.id, scope: 'private' as const, title: entry.payload.title, text: entry.payload.text, createdAt: entry.createdAt })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Appends a block to a text with a blank line, or null when it would exceed the limit */
export function appended(current: string, addition: string, max: number = JOURNAL_LIMITS.text): string | null {
  const next = current.trim() ? `${current.trimEnd()}\n\n${addition.trim()}` : addition.trim();
  return next.length <= max ? next : null;
}

const fail = (message: string): ToolResult => ({ text: message, isError: true });

/** Titles of new quick note entries as the cockpit writes them, in the member's language */
export async function quickTitles(lang: Locale): Promise<QuickNotesTitles> {
  const words = (await loadTranslations(lang)).dmWorkspace.sidebar;
  const date = (value: Date) => new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).format(value);
  return {
    session: (startedAt) => formatMessage(words.notesSessionTitle, { date: date(new Date(startedAt)) }),
    day: (now) => formatMessage(words.notesDayTitle, { date: date(now) }),
    earlier: words.notesEarlierTitle,
  };
}

export const JOURNAL_ARG_KEYS = ['scope', 'title', 'text', 'inGameDate', 'placeId', 'ai'] as const;

export const JOURNAL_PROPERTIES = {
  scope: { type: 'string', enum: ['party', 'private'] },
  title: { type: 'string', maxLength: JOURNAL_LIMITS.title },
  text: { type: 'string', maxLength: JOURNAL_LIMITS.text },
  inGameDate: { type: 'string', maxLength: JOURNAL_LIMITS.inGameDate, description: 'In-game date or time as free text (party entries).' },
  placeId: { type: 'string', description: 'World register node where it happened (party entries).' },
  ...AI_PROPERTY,
} as const;

export interface JournalArgs {
  scope: 'party' | 'private';
  title: string;
  text: string;
  inGameDate: string;
  placeId: string | null;
  /** A played session (session_list); only journal_write takes it, imports don't */
  sessionId: string | null;
  /** Undefined: the caller's default stage */
  ai?: AiStage;
}

/** journal_write takes a session as well; import items don't, since their plan is checked before anything is written */
const JOURNAL_WRITE_KEYS = [...JOURNAL_ARG_KEYS, 'sessionId'] as const;

export function parseJournalArgs(input: PlainObject): JournalArgs {
  return {
    scope: choice(input, 'scope', ['party', 'private'] as const),
    title: text(input, 'title', JOURNAL_LIMITS.title),
    text: text(input, 'text', JOURNAL_LIMITS.text),
    inGameDate: text(input, 'inGameDate', JOURNAL_LIMITS.inGameDate, false),
    placeId: optionalId(input, 'placeId'),
    sessionId: optionalId(input, 'sessionId'),
    ...(input.ai !== undefined ? { ai: aiArg(input) } : {}),
  };
}

/** Saves a new party or private entry (journal module checked); returns its id */
export async function writeJournalEntry(open: OpenCampaign, args: JournalArgs, stage: AiStage = 'generated'): Promise<string> {
  const { scope, title, text: body, inGameDate, placeId, sessionId } = args;
  const ai = args.ai ?? stage;
  if (sessionId && !(await fetchJournalState(open.summary.id)).sessions.some((played) => played.id === sessionId)) throw new Error('sessionId is not a session of this campaign. Use session_list.');
  if (scope === 'private') {
    const payload = parseJournalPrivate({ v: 1, title, text: body, sessionId, ai } satisfies JournalPrivatePayload);
    if (!payload) throw new Error('The entry does not fit the journal format.');
    return (await savePrivateEntry(open.summary.id, payload, null, open.identity)).id;
  }
  const draft: JournalEntryPayload = { v: 1, type: 'entry', title, text: body, author: { kind: 'player' }, sessionId, inGameDate, assignedUserId: null, assignedCharacterId: null, ...(placeId ? { placeId } : {}), ai };
  const payload = parseJournalEntry(draft);
  if (!payload) throw new Error('The entry does not fit the journal format.');
  return (await savePartyEntry(open.summary.id, payload, null, open.keys, open.identity)).id;
}

/** Played sessions, newest first, with the report each one has */
export function sessionLines(sessions: readonly JournalSessionRow[], party: readonly OpenJournalEntry[]): string {
  const time = (value: string) => value.slice(0, 16).replace('T', ' ');
  const lines = [...sessions]
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .map((played) => {
      const report = party.find((entry) => entry.payload.type === 'session' && entry.payload.sessionId === played.id);
      const entries = party.filter((entry) => entry.payload.type === 'entry' && entry.payload.sessionId === played.id).length;
      return `- ${played.id} ${time(played.startedAt)} to ${played.endedAt ? time(played.endedAt) : 'running'} (UTC), ${report ? `report ${report.id}` : 'no report yet'}, ${entries} journal entries`;
    });
  return lines.length ? lines.join('\n') : 'No sessions were played yet.';
}

/** A new report, or the stored one extended; null when the text would pass the limit */
export function reportPayload(previous: JournalEntryPayload | null, sessionId: string, args: { title: string; text: string; inGameDate: string; ai?: AiStage }): JournalEntryPayload | null {
  if (previous) {
    const next = appended(previous.text, args.text);
    if (next === null) return null;
    return { ...previous, text: next, ...(args.title && !previous.title ? { title: args.title } : {}), ...(args.inGameDate && !previous.inGameDate ? { inGameDate: args.inGameDate } : {}), ai: nextAiStage(previous, args.ai ?? 'assisted') };
  }
  return parseJournalEntry({ v: 1, type: 'session', title: args.title, text: args.text, author: { kind: 'player' }, sessionId, inGameDate: args.inGameDate, assignedUserId: null, assignedCharacterId: null, ai: args.ai ?? 'generated' });
}

export function journalTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'journal_list',
      title: 'List journal entries',
      description: 'Lists the journal entries the user can read: party entries (every member reads them) and the user\'s own private entries, newest first, with id, title and the start of the text. Filter with words.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, query: { type: 'string' } }, required: ['campaign'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'query']);
        const publicId = campaignArg(input);
        const words = text(input, 'query', 200, false).toLowerCase().split(/\s+/).filter(Boolean);
        try {
          const open = await session.open(publicId);
          requireModule(open, 'journal');
          const { party, own } = await loadJournal(open);
          const items = journalItems(party, own).filter((item) => words.every((word) => `${item.title} ${item.text}`.toLowerCase().includes(word)));
          const lines = items.map((item) => `- ${item.id} [${item.scope}] "${item.title || '(untitled)'}" ${item.createdAt.slice(0, 10)}: ${excerpt(item.text.replace(/\s+/g, ' '))}`);
          return { text: lines.length ? lines.join('\n') : 'No matching entries.', structured: { entries: items.map(({ text: _text, ...rest }) => rest) } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'journal_read',
      title: 'Read a journal entry',
      description: 'Returns the full title and text of one journal entry (party or own private) by id.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, id: { type: 'string' } }, required: ['campaign', 'id'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'id']);
        const publicId = campaignArg(input);
        const id = optionalId(input, 'id');
        try {
          const open = await session.open(publicId);
          requireModule(open, 'journal');
          const { party, own } = await loadJournal(open);
          const item = journalItems(party, own).find((entry) => entry.id === id);
          if (!item) return fail('No journal entry with this id that the user can read.');
          return { text: `# ${item.title || '(untitled)'} [${item.scope}]\n\n${item.text}`, structured: { ...item } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'journal_write',
      title: 'Write a journal entry',
      description:
        'Creates a journal entry. scope "party": every member reads it (diaries, summaries, letters the party found). scope "private": only the user reads it (personal notes, a character\'s private diary). Plain text with paragraphs; mention world register nodes as @[world:<id>]. placeId optionally names where it happened.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, ...JOURNAL_PROPERTIES, sessionId: { type: 'string', description: 'A played session from session_list the entry belongs to.' } }, required: ['campaign', 'scope', 'title', 'text'], additionalProperties: false },
      async call(input) {
        only(input, ['campaign', ...JOURNAL_WRITE_KEYS]);
        const publicId = campaignArg(input);
        const args = parseJournalArgs(input);
        try {
          const open = await session.open(publicId);
          requireModule(open, 'journal');
          const id = await writeJournalEntry(open, args);
          return { text: `Saved ${args.scope} entry ${id}.`, structured: { id, scope: args.scope } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'quick_note',
      title: 'Add a quick note',
      description: 'Adds a short note as a bullet point to the member\'s private quick notes, like the notes box in the session cockpit: the entry of the running session, otherwise the one of today (created when missing). Only the member reads it. For longer texts use journal_write.',
      inputSchema: {
        type: 'object',
        properties: { ...CAMPAIGN_PROPERTY, text: { type: 'string', maxLength: QUICK_NOTE_MAX, description: 'One note; line breaks become spaces. Mentions as @[world:<id>] or @[character:<id>].' }, language: { type: 'string', enum: ['en', 'de'], description: 'Language of the member, for the title of a new entry. Default en.' }, ...AI_PROPERTY },
        required: ['campaign', 'text'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'text', 'language', 'ai']);
        const publicId = campaignArg(input);
        const note = text(input, 'text', QUICK_NOTE_MAX);
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        const stage = aiArg(input) ?? 'generated';
        try {
          const open = await session.open(publicId);
          requireModule(open, 'journal');
          const state = await addQuickNote(open.summary.id, note, open.identity, await quickTitles(lang), { ai: stage });
          const entry = state.entry;
          return { text: `Added the note to the private entry ${entry?.id ?? ''} "${entry?.payload.title ?? ''}".`, structured: { id: entry?.id ?? null } };
        } catch (err) {
          if (err instanceof JournalError && err.status === 413) return fail('Today\'s quick notes are full. Write a new private entry with journal_write instead.');
          return fail(explain(err));
        }
      },
    },
    {
      name: 'journal_append',
      title: 'Extend a journal entry',
      description: 'Appends text to an existing journal entry (a party entry the user may edit, or an own private entry), separated by a blank line. Use it to extend notes without rewriting them.',
      inputSchema: {
        type: 'object',
        properties: { ...CAMPAIGN_PROPERTY, id: { type: 'string' }, text: { type: 'string', maxLength: JOURNAL_LIMITS.text }, ...AI_PROPERTY },
        required: ['campaign', 'id', 'text'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'id', 'text', 'ai']);
        const publicId = campaignArg(input);
        const id = optionalId(input, 'id');
        const addition = text(input, 'text', JOURNAL_LIMITS.text);
        const stage = aiArg(input) ?? 'assisted';
        try {
          const open = await session.open(publicId);
          requireModule(open, 'journal');
          const { party, own } = await loadJournal(open);
          const shared = party.find((entry) => entry.id === id);
          if (shared) {
            const next = appended(shared.payload.text, addition);
            if (next === null) return fail(`The entry would exceed ${JOURNAL_LIMITS.text} characters; write a new entry instead.`);
            await savePartyEntry(open.summary.id, { ...shared.payload, text: next, ai: nextAiStage(shared.payload, stage) }, shared, open.keys, open.identity);
            return { text: `Extended party entry ${shared.id}.`, structured: { id: shared.id } };
          }
          const mine = own.find((entry) => entry.id === id);
          if (!mine) return fail('No journal entry with this id that the user can read.');
          const next = appended(mine.payload.text, addition);
          if (next === null) return fail(`The entry would exceed ${JOURNAL_LIMITS.text} characters; write a new entry instead.`);
          await savePrivateEntry(open.summary.id, { ...mine.payload, text: next, ai: nextAiStage(mine.payload, stage) }, mine, open.identity);
          return { text: `Extended private entry ${mine.id}.`, structured: { id: mine.id } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'session_list',
      title: 'List played sessions',
      description: 'Lists the campaign\'s played sessions (newest first) with start and end, whether a session report exists and how many journal entries belong to each. Use the id with journal_write (sessionId) or session_report_write.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY }, required: ['campaign'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign']);
        const publicId = campaignArg(input);
        try {
          const open = await session.open(publicId);
          requireModule(open, 'journal');
          const [party, state] = await Promise.all([loadPartyJournal(open.summary.id, open.keys, open.identity), fetchJournalState(open.summary.id)]);
          return { text: sessionLines(state.sessions, party.entries), structured: { sessions: state.sessions } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'session_report_write',
      title: 'Write a session report',
      description: 'DM roles: writes the report of a played session (every member reads it in the journal under that session). When the session has a report already, the text is appended to it. Summarize from chat_read, the journal and the user\'s notes; mention world nodes as @[world:<id>] and characters as @[character:<id>]. Keep DM secrets out: players read it.',
      inputSchema: {
        type: 'object',
        properties: { ...CAMPAIGN_PROPERTY, sessionId: { type: 'string', description: 'From session_list.' }, title: { type: 'string', maxLength: JOURNAL_LIMITS.title, description: 'Optional; the journal shows the session date.' }, text: { type: 'string', maxLength: JOURNAL_LIMITS.text }, inGameDate: JOURNAL_PROPERTIES.inGameDate, ...AI_PROPERTY },
        required: ['campaign', 'sessionId', 'text'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'sessionId', 'title', 'text', 'inGameDate', 'ai']);
        const publicId = campaignArg(input);
        const sessionId = optionalId(input, 'sessionId');
        const args = { title: text(input, 'title', JOURNAL_LIMITS.title, false), text: text(input, 'text', JOURNAL_LIMITS.text), inGameDate: text(input, 'inGameDate', JOURNAL_LIMITS.inGameDate, false), ...(input.ai !== undefined ? { ai: aiArg(input) } : {}) };
        try {
          const open = await session.open(publicId);
          requireDm(open);
          requireModule(open, 'journal');
          const [party, state] = await Promise.all([loadPartyJournal(open.summary.id, open.keys, open.identity), fetchJournalState(open.summary.id)]);
          if (!sessionId || !state.sessions.some((played) => played.id === sessionId)) return fail('sessionId is not a session of this campaign. Use session_list.');
          const stored = party.entries.find((entry) => entry.payload.type === 'session' && entry.payload.sessionId === sessionId) ?? null;
          const payload = reportPayload(stored?.payload ?? null, sessionId, args);
          if (!payload) return fail(stored ? `The report would exceed ${JOURNAL_LIMITS.text} characters; write a journal entry for this session instead.` : 'The report does not fit the journal format.');
          const saved = await savePartyEntry(open.summary.id, payload, stored, open.keys, open.identity);
          return { text: `${stored ? 'Extended' : 'Wrote'} the report ${saved.id} of session ${sessionId}.`, structured: { id: saved.id } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
