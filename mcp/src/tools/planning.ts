/**
 * Planning tools for DM roles (plan 20261215_plan_claude_mcp_server.md,
 * focus of 2026-12-15): the DM's preparation, secrets and scene plans go
 * into planning folders and entries (always `gm`). Texts come as Markdown
 * and are converted with `markdownToDoc`, then checked by `parsePlanEntry`
 * and saved through `savePlanEntry` like the planning page does.
 */
import type { Tool, ToolResult } from '../protocol';
import { AI_PROPERTY, aiArg, CAMPAIGN_PROPERTY, campaignArg, choice, InputError, only, optionalId, text } from '../input';
import { ContentRequestError } from '../../../src/lib/campaignContent/client';
import { nextAiStage, type AiStage } from '../../../src/lib/campaignContent/aiMark';
import type { PlainObject } from '../../../src/lib/validate';
import type { OpenCampaign } from '../session';
import { isPlanDate, parsePlanEntry, parsePlanFolder, PLAN_ENTRY_TYPES, PLAN_LIMITS, type PlanEntryPayload, type PlanFolderPayload } from '../../../src/lib/planning/entry';
import { textOf } from '../../../src/lib/planning/liveSave';
import { ensureHeadingIds, PLAN_DOC_LIMITS, type PlanDoc } from '../../../src/lib/planning/doc';
import { loadPlanning, savePlanEntry, savePlanFolder, type OpenPlanEntry, type OpenPlanFolder } from '../../../src/lib/planning/store';
import { appendMarkdown, docToMarkdown, markdownToDoc } from '../../../src/lib/textImport/markdown';
import { CancelledError } from '../cancel';
import { explain, requireDm, requireModule, type ToolContext } from './context';
import { appendWhileLive, LiveBusyError, LiveUnavailableError, LiveUnsavedError, type LiveFailure } from '../planLive';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

const UNREACHABLE = 'The campaign server could not be reached. Ask the user to check the internet connection, then try again.';
const STORED_MEANWHILE = 'Somebody stored a newer version of this entry at the same moment. Read it with plan_read, then try again.';
const LATER = 'Try again in a minute; if it stays that way, ask the user to report it';

/** What stopped an addition and what helps, for the user; nothing was stored in any of these cases */
export function liveFailure({ reason, status }: LiveUnavailableError, origin: string): string {
  const why: Record<LiveFailure, string> = {
    unreachable: UNREACHABLE,
    server: `The campaign server cannot pass live changes on right now, so it is unknown whether somebody has the entry open. The assistant can't solve this. ${LATER} (server answer ${status}).`,
    silent: `The campaign server opened the live channel of the planning but sent nothing through it. ${LATER} (live channel stays silent).`,
    ended: 'The live channel of the planning broke off. Try again now.',
    'not-understood': `The campaign server did not understand this assistant (server answer ${status}). Ask the user to download the current assistant from ${new URL('/assistant', origin).href} and restart it.`,
    'too-many': 'There were too many live changes within a minute. Wait a minute, then add the texts one after another.',
    outdated: `This assistant is too old to save. Ask the user to download the current one from ${new URL('/assistant', origin).href} and restart it.`,
    'signed-out': 'The sign-in ran out. Call the "connect" tool and show the user the link.',
    forbidden: 'The user no longer has a DM role in this campaign.',
    stored: STORED_MEANWHILE,
  };
  return `Nothing was added to the entry. ${why[reason]}`;
}

/** What Node's fetch throws when the server gives no answer at all */
const isUnanswered = (err: unknown) => err instanceof TypeError && err.message === 'fetch failed';

/**
 * What stopped an addition outside the live channel. `storing`: the write to
 * the server had begun; then only a refusal (4xx) says that nothing was
 * stored, everything else leaves it open, and a second try could double the
 * text.
 */
export function appendFailure(err: unknown, storing: boolean): string {
  const refused = err instanceof ContentRequestError && err.status >= 400 && err.status < 500;
  if (storing && !refused && !(err instanceof CancelledError)) {
    return `The campaign server did not confirm the addition, so it is unknown whether it was stored. Read the entry with plan_read first and add the text again only if it is missing.${isUnanswered(err) ? ' If the server cannot be reached, ask the user to check the internet connection.' : ''}`;
  }
  const why = isUnanswered(err) ? UNREACHABLE : refused && err.status === 409 ? STORED_MEANWHILE : explain(err);
  return `Nothing was added to the entry. ${why}`;
}

/**
 * Runs the additions to one entry one after another: agents like to send
 * several at once, and each has to build on the version the last one stored.
 */
export function inTurn(): <T>(key: string, work: () => Promise<T>) => Promise<T> {
  const last = new Map<string, Promise<unknown>>();
  return (key, work) => {
    const mine = (last.get(key) ?? Promise.resolve()).then(work, work);
    last.set(key, mine);
    const done = () => {
      if (last.get(key) === mine) last.delete(key);
    };
    mine.then(done, done);
    return mine;
  };
}

/** How often the text holds these blocks, one after another */
export function countBlocks(doc: PlanDoc, blocks: PlanDoc['content']): number {
  const have = doc.content.map(textOf);
  const want = blocks.map(textOf);
  return have.filter((_, start) => want.every((block, offset) => have[start + offset] === block)).length;
}

/** Next sort value after the existing ones */
export const nextSort = (sorts: readonly number[]): number => (sorts.length ? Math.max(...sorts) + 1 : 0);

export const PLAN_ARG_KEYS = ['folderId', 'folderTitle', 'plannedDate', 'type', 'title', 'text', 'placeId', 'ai'] as const;

export const PLAN_PROPERTIES = {
  folderId: { type: 'string' },
  folderTitle: { type: 'string', maxLength: PLAN_LIMITS.title },
  plannedDate: { type: 'string', description: 'YYYY-MM-DD, only with folderTitle for a new session folder.' },
  type: { type: 'string', enum: [...PLAN_ENTRY_TYPES] },
  title: { type: 'string', maxLength: PLAN_LIMITS.title },
  text: { type: 'string', description: 'Markdown.' },
  placeId: { type: 'string', description: 'World register node the entry is about.' },
  ...AI_PROPERTY,
} as const;

export interface PlanArgs {
  folderId: string | null;
  folderTitle: string;
  plannedDate: string;
  type: PlanEntryPayload['type'];
  title: string;
  markdown: string;
  placeId: string | null;
  /** Undefined: the caller's default stage */
  ai?: AiStage;
}

export function parsePlanArgs(input: PlainObject): PlanArgs {
  const args: PlanArgs = {
    folderId: optionalId(input, 'folderId'),
    folderTitle: text(input, 'folderTitle', PLAN_LIMITS.title, false),
    plannedDate: text(input, 'plannedDate', 10, false),
    type: choice(input, 'type', PLAN_ENTRY_TYPES),
    title: text(input, 'title', PLAN_LIMITS.title),
    markdown: text(input, 'text', PLAN_DOC_LIMITS.text),
    placeId: optionalId(input, 'placeId'),
    ...(input.ai !== undefined ? { ai: aiArg(input) } : {}),
  };
  if (!args.folderId && !args.folderTitle) throw new InputError('Give folderId or folderTitle.');
  if (args.plannedDate && !isPlanDate(args.plannedDate)) throw new InputError('plannedDate must be YYYY-MM-DD.');
  return args;
}

/** Saves a new entry, creating its folder by title when missing (DM roles and module checked) */
export async function writePlanEntry(open: OpenCampaign, args: PlanArgs, stage: AiStage = 'generated'): Promise<{ id: string; folderId: string; folderTitle: string }> {
  const { folders, entries } = await loadPlanning(open.summary.id, open.keys, open.identity);
  let folder: OpenPlanFolder | undefined = args.folderId
    ? folders.find((item) => item.id === args.folderId)
    : folders.find((item) => item.payload.title.toLowerCase() === args.folderTitle.toLowerCase());
  if (args.folderId && !folder) throw new Error('No planning folder with this id. Use plan_list.');
  if (!folder) {
    const payload = parsePlanFolder({ v: 1, title: args.folderTitle, plannedDate: args.plannedDate || null, sort: nextSort(folders.map((item) => item.payload.sort)) } satisfies PlanFolderPayload);
    if (!payload) throw new Error('The folder does not fit the planning format.');
    folder = await savePlanFolder(open.summary.id, payload, null, open.keys, open.identity);
  }
  const target = folder;
  const draft: PlanEntryPayload = {
    v: 1,
    folderId: target.id,
    sort: nextSort(entries.filter((entry) => entry.payload.folderId === target.id).map((entry) => entry.payload.sort)),
    type: args.type,
    title: args.title,
    doc: markdownToDoc(args.markdown),
    done: [],
    played: false,
    encounterId: null,
    placeId: args.placeId,
    ai: args.ai ?? stage,
  };
  const payload = parsePlanEntry(draft);
  if (!payload) throw new Error('The entry does not fit the planning format (too long or unsupported formatting).');
  const saved = await savePlanEntry(open.summary.id, payload, null, open.keys, open.identity);
  return { id: saved.id, folderId: target.id, folderTitle: target.payload.title };
}

export function planningTools({ session, origin }: ToolContext): Tool[] {
  const appending = inTurn();
  return [
    {
      name: 'plan_list',
      title: 'List planning',
      description: 'DM roles: lists planning folders (sessions with a date, or collections such as "Ideas") and their entries with id, type and title.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY }, required: ['campaign'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign']);
        const publicId = campaignArg(input);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          requireModule(open, 'planning');
          const { folders, entries } = await loadPlanning(open.summary.id, open.keys, open.identity);
          const lines = folders
            .sort((a, b) => (a.payload.plannedDate ?? '9999').localeCompare(b.payload.plannedDate ?? '9999') || a.payload.sort - b.payload.sort)
            .flatMap((folder) => [
              `- folder ${folder.id}: "${folder.payload.title}"${folder.payload.plannedDate ? ` (${folder.payload.plannedDate})` : ''}`,
              ...entries
                .filter((entry) => entry.payload.folderId === folder.id)
                .sort((a, b) => a.payload.sort - b.payload.sort)
                .map((entry) => `  - entry ${entry.id} [${entry.payload.type}] "${entry.payload.title}"`),
            ]);
          return { text: lines.length ? lines.join('\n') : 'No planning yet.' };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'plan_read',
      title: 'Read a planning entry',
      description: 'DM roles: returns the title, type and text of one planning entry.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, id: { type: 'string' } }, required: ['campaign', 'id'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'id']);
        const publicId = campaignArg(input);
        const id = optionalId(input, 'id');
        try {
          const open = await session.open(publicId);
          requireDm(open);
          requireModule(open, 'planning');
          const entry = (await loadPlanning(open.summary.id, open.keys, open.identity)).entries.find((item) => item.id === id);
          if (!entry) return fail('No planning entry with this id.');
          return { text: `# ${entry.payload.title} [${entry.payload.type}]\n\n${docToMarkdown(entry.payload.doc)}` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'plan_write',
      title: 'Write a planning entry',
      description: `DM roles: creates a planning entry (only DM roles ever read it) in a folder. Give folderId of an existing folder, or folderTitle to use or create a folder of that name (with plannedDate YYYY-MM-DD for a session, without for a collection such as "Ideas"). Types: ${PLAN_ENTRY_TYPES.join(', ')}. text is Markdown (headings, lists, tables, bold, italic, links).`,
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, ...PLAN_PROPERTIES }, required: ['campaign', 'type', 'title', 'text'], additionalProperties: false },
      async call(input) {
        only(input, ['campaign', ...PLAN_ARG_KEYS]);
        const publicId = campaignArg(input);
        const args = parsePlanArgs(input);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          requireModule(open, 'planning');
          const saved = await writePlanEntry(open, args);
          return { text: `Saved planning entry ${saved.id} in folder "${saved.folderTitle}".` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'plan_append',
      title: 'Extend a planning entry',
      description: 'DM roles: appends Markdown to the end of a planning entry. Use it to extend the DM\'s notes without rewriting them. When the entry is open in a browser, the addition appears there at once and the next save there keeps it. Send all paragraphs for one entry in a single call: additions to an entry run one after another (up to about 4 seconds each), and repeating a call that was broken off could add its text twice.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, id: { type: 'string' }, text: { type: 'string', description: 'Markdown.' }, ...AI_PROPERTY }, required: ['campaign', 'id', 'text'], additionalProperties: false },
      async call(input) {
        only(input, ['campaign', 'id', 'text', 'ai']);
        const publicId = campaignArg(input);
        const id = optionalId(input, 'id');
        const markdown = text(input, 'text', PLAN_DOC_LIMITS.text);
        const stage = aiArg(input) ?? 'assisted';
        return appending(id ?? '', async () => {
          let storing = false;
          try {
            const open = await session.open(publicId);
            requireDm(open);
            requireModule(open, 'planning');
            const entry = (await loadPlanning(open.summary.id, open.keys, open.identity)).entries.find((item) => item.id === id);
            if (!entry) return fail('No planning entry with this id.');
            const parsed = parsePlanEntry({ ...entry.payload, doc: appendMarkdown(entry.payload.doc, markdown), ai: nextAiStage(entry.payload, stage) });
            if (!parsed) return fail('The entry would get too long or the formatting is not supported.');
            // Heading ids are fixed before the live write, so the open editors and the stored entry get the same ones
            const payload = { ...parsed, doc: ensureHeadingIds(parsed.doc) };
            const added = markdownToDoc(markdown).content.length;
            const dm = open.keys.keys.dm;
            if (!dm) return fail('The DM key of this campaign is not available on this device.');
            const blocks = payload.doc.content.slice(payload.doc.content.length - added);
            const live = await appendWhileLive({
              campaignId: open.summary.id,
              entryId: entry.id,
              dm,
              revision: entry.handle.revision,
              stored: entry.payload.doc,
              blocks,
              store: async (shared) => {
                storing = true;
                const save = async (next: PlanEntryPayload, previous: OpenPlanEntry) => (await savePlanEntry(open.summary.id, next, previous, open.keys, open.identity)).handle.revision;
                try {
                  return await save(payload, entry);
                } catch (err) {
                  if (!shared || !(err instanceof ContentRequestError) || err.status !== 409) throw err;
                  // Somebody stored in between, perhaps an editor that had the addition already
                  const fresh = (await loadPlanning(open.summary.id, open.keys, open.identity)).entries.find((item) => item.id === id);
                  if (!fresh) throw err;
                  if (countBlocks(fresh.payload.doc, blocks) > countBlocks(entry.payload.doc, blocks)) return fresh.handle.revision;
                  const again = parsePlanEntry({ ...fresh.payload, doc: { ...fresh.payload.doc, content: [...fresh.payload.doc.content, ...blocks] }, ai: nextAiStage(fresh.payload, stage) });
                  if (!again) throw err;
                  return save(again, fresh);
                }
              },
            });
            return {
              text: live === 'appended' ? `Extended planning entry ${entry.id}; the editors who have it open see the addition now.` : `Extended planning entry ${entry.id}.`,
            };
          } catch (err) {
            if (err instanceof LiveBusyError) return fail('This entry is open in a browser right now and its text could not be shared. Nothing was saved; ask the user to save or close the entry there, then try again.');
            if (err instanceof LiveUnsavedError) return fail('The addition is already in the browser that has this entry open, but it could not be stored. Do not repeat it; ask the user to save the entry there.');
            if (err instanceof LiveUnavailableError) return fail(liveFailure(err, origin));
            return fail(appendFailure(err, storing));
          }
        });
      },
    },
  ];
}
