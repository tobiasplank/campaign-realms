/**
 * Planning module (phase P): payloads of session folders and their entries
 * (campaign content of kind 'plan_folder' / 'plan_entry', visibility 'gm'),
 * strict parsers and the helpers for order, sections and backlinks.
 */
import { HEADING_ID, parsePlanDoc, planHeadings, planLinks, type PlanDoc } from './doc';
import { isObject, UUID } from '../validate';
import { readAiMark, type AiMarked } from '../campaignContent/aiMark';

export const PLAN_VERSION = 1;
export const PLAN_LIMITS = { title: 200, done: 500 } as const;
export const PLAN_ENTRY_TYPES = ['scene', 'encounter', 'npc', 'place', 'puzzle', 'note'] as const;
export type PlanEntryType = (typeof PLAN_ENTRY_TYPES)[number];

export interface PlanFolderPayload {
  v: 1;
  title: string;
  /** Planned play date ('YYYY-MM-DD'); null for collections ("Ideas", "Later") */
  plannedDate: string | null;
  /** Order among folders on the same date and among collections */
  sort: number;
  /** One of the painted landscapes (`BANNER_PRESETS`); an unknown one shows none */
  picture?: string;
}

export interface PlanEntryPayload {
  v: 1;
  folderId: string;
  sort: number;
  type: PlanEntryType;
  title: string;
  doc: PlanDoc;
  /** Ids of the sections checked off during play */
  done: string[];
  /** The whole entry was played (moving open entries skips it) */
  played: boolean;
  /** Prepared encounter (campaign_content of kind 'encounter') */
  encounterId: string | null;
  /** World register node (`world` content) */
  placeId: string | null;
  /** Created through the assistant (`aiMark.ts`) */
  ai?: AiMarked['ai'];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every((key) => keys.includes(key));
const cleanTitle = (value: unknown): string | null => (typeof value === 'string' && value.trim() && value.trim().length <= PLAN_LIMITS.title ? value.trim() : null);
const optionalId = (value: unknown): string | null | undefined => (value === null ? null : typeof value === 'string' && UUID.test(value) ? value.toLowerCase() : undefined);
const PICTURE = /^[a-z][a-z0-9-]{0,59}$/;
const isSort = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e12;

export function isPlanDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function parsePlanFolder(value: unknown): PlanFolderPayload | null {
  if (!isObject(value) || value.v !== PLAN_VERSION || !hasOnly(value, ['v', 'title', 'plannedDate', 'sort', 'picture'])) return null;
  const title = cleanTitle(value.title);
  if (!title || !isSort(value.sort)) return null;
  if (value.plannedDate !== null && !isPlanDate(value.plannedDate)) return null;
  if (value.picture !== undefined && (typeof value.picture !== 'string' || !PICTURE.test(value.picture))) return null;
  return { v: PLAN_VERSION, title, plannedDate: value.plannedDate, sort: value.sort, ...(value.picture ? { picture: value.picture } : {}) };
}

export function parsePlanEntry(value: unknown): PlanEntryPayload | null {
  if (!isObject(value) || value.v !== PLAN_VERSION || !hasOnly(value, ['v', 'folderId', 'sort', 'type', 'title', 'doc', 'done', 'played', 'encounterId', 'placeId', 'ai'])) return null;
  const title = cleanTitle(value.title);
  const folderId = optionalId(value.folderId);
  const encounterId = optionalId(value.encounterId);
  const placeId = optionalId(value.placeId);
  if (!title || !folderId || encounterId === undefined || placeId === undefined || !isSort(value.sort) || typeof value.played !== 'boolean') return null;
  if (!(PLAN_ENTRY_TYPES as readonly unknown[]).includes(value.type)) return null;
  if (!Array.isArray(value.done) || value.done.length > PLAN_LIMITS.done || !value.done.every((id) => typeof id === 'string' && HEADING_ID.test(id))) return null;
  const doc = parsePlanDoc(value.doc);
  const mark = readAiMark(value.ai);
  if (!doc || !mark) return null;
  return { v: PLAN_VERSION, folderId, sort: value.sort, type: value.type as PlanEntryType, title, doc, done: [...new Set(value.done as string[])], played: value.played, encounterId, placeId, ...mark };
}

/** The day as a date of the reader's own calendar, for texts such as "9 January" */
export function planDay(date: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
}

// ---------------------------------------------------------------------------
// Order
// ---------------------------------------------------------------------------

/** A sort key between two neighbours (null at either end) */
export function sortBetween(before: number | null, after: number | null): number {
  if (before === null && after === null) return 0;
  if (before === null) return (after as number) - 1;
  if (after === null) return before + 1;
  return (before + after) / 2;
}

interface Sorted<T> {
  id: string;
  payload: T;
}

/** Dated folders with the newest date first, collections after them; among equals the one made last comes first (FB-20) */
export function sortFolders<T extends Sorted<PlanFolderPayload>>(folders: readonly T[]): T[] {
  return [...folders].sort((a, b) => {
    const left = a.payload.plannedDate;
    const right = b.payload.plannedDate;
    if (left !== right) {
      if (left === null) return 1;
      if (right === null) return -1;
      return left < right ? 1 : -1;
    }
    return b.payload.sort - a.payload.sort || b.id.localeCompare(a.id);
  });
}

export function sortEntries<T extends Sorted<PlanEntryPayload>>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => a.payload.sort - b.payload.sort || a.id.localeCompare(b.id));
}

/** Sort key that moves an entry one step up or down within its folder; null at the edge */
export function moveSort<T extends Sorted<PlanEntryPayload>>(entries: readonly T[], id: string, delta: -1 | 1): number | null {
  const list = sortEntries(entries);
  const index = list.findIndex((entry) => entry.id === id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= list.length) return null;
  // Place it beyond the neighbour it swaps with
  const beyond = list[target + delta];
  return sortBetween(delta === -1 ? (beyond?.payload.sort ?? null) : list[target].payload.sort, delta === -1 ? list[target].payload.sort : (beyond?.payload.sort ?? null));
}

/** Sort key after the last entry of a folder */
export const endSort = (entries: readonly Sorted<PlanEntryPayload>[]): number => entries.reduce((max, entry) => Math.max(max, entry.payload.sort), -1) + 1;

/** The next dated folder after this one, for moving entries that were not played */
export function nextFolder<T extends Sorted<PlanFolderPayload>>(folders: readonly T[], id: string): T | null {
  const dated = sortFolders(folders).filter((folder) => folder.payload.plannedDate !== null);
  const index = dated.findIndex((folder) => folder.id === id);
  return index > 0 ? dated[index - 1] : null;
}

/** Entries of a folder that still wait to be played */
export const openEntries = <T extends Sorted<PlanEntryPayload>>(entries: readonly T[], folderId: string): T[] => sortEntries(entries.filter((entry) => entry.payload.folderId === folderId && !entry.payload.played));

// ---------------------------------------------------------------------------
// Sections and links
// ---------------------------------------------------------------------------

export interface Backlink {
  entryId: string;
  title: string;
}

/** Who links to which entry or section: key `<entryId>#<headingId>` (or `<entryId>#` for the entry) */
export function backlinks(entries: readonly Sorted<PlanEntryPayload>[]): Map<string, Backlink[]> {
  const result = new Map<string, Backlink[]>();
  for (const entry of entries) {
    for (const target of planLinks(entry.payload.doc)) {
      if (target.entry === entry.id && target.heading === null) continue;
      const key = `${target.entry}#${target.heading ?? ''}`;
      const list = result.get(key) ?? [];
      if (!list.some((item) => item.entryId === entry.id)) list.push({ entryId: entry.id, title: entry.payload.title });
      result.set(key, list);
    }
  }
  return result;
}

/** Checked sections that still exist, and how many there are */
export function progress(payload: PlanEntryPayload): { done: number; total: number } {
  const ids = planHeadings(payload.doc).map((heading) => heading.id);
  return { done: ids.filter((id) => payload.done.includes(id)).length, total: ids.length };
}
