/**
 * Planning tools for DM roles (plan 20261215_plan_claude_mcp_server.md,
 * focus of 2026-12-15): the DM's preparation, secrets and scene plans go
 * into planning folders and entries (always `gm`). Texts come as Markdown
 * and are converted with `markdownToDoc`, then checked by `parsePlanEntry`
 * and saved through `savePlanEntry` like the planning page does.
 */
import type { Tool, ToolResult } from '../protocol';
import { CAMPAIGN_PROPERTY, campaignArg, choice, only, optionalId, text } from '../input';
import { isPlanDate, parsePlanEntry, parsePlanFolder, PLAN_ENTRY_TYPES, PLAN_LIMITS, type PlanEntryPayload, type PlanFolderPayload } from '../../../src/lib/planning/entry';
import { PLAN_DOC_LIMITS } from '../../../src/lib/planning/doc';
import { loadPlanning, savePlanEntry, savePlanFolder, type OpenPlanFolder } from '../../../src/lib/planning/store';
import { appendMarkdown, docToMarkdown, markdownToDoc } from '../../../src/lib/textImport/markdown';
import { explain, requireDm, requireModule, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

/** Next sort value after the existing ones */
export const nextSort = (sorts: readonly number[]): number => (sorts.length ? Math.max(...sorts) + 1 : 0);

export function planningTools({ session }: ToolContext): Tool[] {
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
          return { text: lines.length ? lines.join('\n') : 'No planning yet.', structured: { folders: folders.map((folder) => ({ id: folder.id, ...folder.payload })), entries: entries.map((entry) => ({ id: entry.id, folderId: entry.payload.folderId, type: entry.payload.type, title: entry.payload.title })) } };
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
      description: `DM roles: creates a planning entry (only DM roles ever read it) in a folder. Give folderId of an existing folder, or folderTitle to use or create a folder of that name (with plannedDate YYYY-MM-DD for a session, without for a collection such as "Ideas"). Types: ${PLAN_ENTRY_TYPES.join(', ')}. text is Markdown (headings, lists, bold, italic, links).`,
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          folderId: { type: 'string' },
          folderTitle: { type: 'string', maxLength: PLAN_LIMITS.title },
          plannedDate: { type: 'string', description: 'YYYY-MM-DD, only with folderTitle for a new session folder.' },
          type: { type: 'string', enum: [...PLAN_ENTRY_TYPES] },
          title: { type: 'string', maxLength: PLAN_LIMITS.title },
          text: { type: 'string', description: 'Markdown.' },
          placeId: { type: 'string', description: 'World register node the entry is about.' },
        },
        required: ['campaign', 'type', 'title', 'text'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'folderId', 'folderTitle', 'plannedDate', 'type', 'title', 'text', 'placeId']);
        const publicId = campaignArg(input);
        const folderId = optionalId(input, 'folderId');
        const folderTitle = text(input, 'folderTitle', PLAN_LIMITS.title, false);
        const plannedDate = text(input, 'plannedDate', 10, false);
        const type = choice(input, 'type', PLAN_ENTRY_TYPES);
        const title = text(input, 'title', PLAN_LIMITS.title);
        const markdown = text(input, 'text', PLAN_DOC_LIMITS.text);
        const placeId = optionalId(input, 'placeId');
        if (!folderId && !folderTitle) return fail('Give folderId or folderTitle.');
        if (plannedDate && !isPlanDate(plannedDate)) return fail('plannedDate must be YYYY-MM-DD.');
        try {
          const open = await session.open(publicId);
          requireDm(open);
          requireModule(open, 'planning');
          const { folders, entries } = await loadPlanning(open.summary.id, open.keys, open.identity);
          let folder: OpenPlanFolder | undefined = folderId ? folders.find((item) => item.id === folderId) : folders.find((item) => item.payload.title.toLowerCase() === folderTitle.toLowerCase());
          if (folderId && !folder) return fail('No planning folder with this id. Use plan_list.');
          if (!folder) {
            const payload = parsePlanFolder({ v: 1, title: folderTitle, plannedDate: plannedDate || null, sort: nextSort(folders.map((item) => item.payload.sort)) } satisfies PlanFolderPayload);
            if (!payload) return fail('The folder does not fit the planning format.');
            folder = await savePlanFolder(open.summary.id, payload, null, open.keys, open.identity);
          }
          const draft: PlanEntryPayload = {
            v: 1,
            folderId: folder.id,
            sort: nextSort(entries.filter((entry) => entry.payload.folderId === folder.id).map((entry) => entry.payload.sort)),
            type,
            title,
            doc: markdownToDoc(markdown),
            done: [],
            played: false,
            encounterId: null,
            placeId,
          };
          const payload = parsePlanEntry(draft);
          if (!payload) return fail('The entry does not fit the planning format (too long or unsupported formatting).');
          const saved = await savePlanEntry(open.summary.id, payload, null, open.keys, open.identity);
          return { text: `Saved planning entry ${saved.id} in folder "${folder.payload.title}".`, structured: { id: saved.id, folderId: folder.id } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'plan_append',
      title: 'Extend a planning entry',
      description: 'DM roles: appends Markdown to the end of a planning entry. Use it to extend the DM\'s notes without rewriting them. Planning entries are co-edited live in the browser: ask the user to close this entry in the planning page first, or an open editor may save over the addition.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, id: { type: 'string' }, text: { type: 'string', description: 'Markdown.' } }, required: ['campaign', 'id', 'text'], additionalProperties: false },
      async call(input) {
        only(input, ['campaign', 'id', 'text']);
        const publicId = campaignArg(input);
        const id = optionalId(input, 'id');
        const markdown = text(input, 'text', PLAN_DOC_LIMITS.text);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          requireModule(open, 'planning');
          const entry = (await loadPlanning(open.summary.id, open.keys, open.identity)).entries.find((item) => item.id === id);
          if (!entry) return fail('No planning entry with this id.');
          const payload = parsePlanEntry({ ...entry.payload, doc: appendMarkdown(entry.payload.doc, markdown) });
          if (!payload) return fail('The entry would get too long or the formatting is not supported.');
          await savePlanEntry(open.summary.id, payload, entry, open.keys, open.identity);
          return { text: `Extended planning entry ${entry.id}.`, structured: { id: entry.id } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
