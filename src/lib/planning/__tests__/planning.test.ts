import { describe, expect, it } from 'vitest';
import { ensureHeadingIds, newHeadingId, parsePlanDoc, planHeadings, planLinks, type PlanDoc } from '../doc';
import { backlinks, endSort, isPlanDate, moveSort, nextFolder, openEntries, parsePlanEntry, parsePlanFolder, planDay, progress, sortEntries, sortFolders, type PlanEntryPayload } from '../entry';
import { parseContentPayload } from '../../campaignContent/registry';
import { PLANNING_CONTENT } from '../kinds';
import { withoutItem, withSavedEntry, withSavedFolder, type PlanningLoad } from '../store';
import type { ContentHandle } from '../../campaignContent/client';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const doc: PlanDoc = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2, id: 'gate0001' }, content: [{ type: 'text', text: 'At the gate' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'If they bribe the guard, go to ' }, { type: 'text', text: 'the back door', marks: [{ type: 'planLink', attrs: { entry: id(2), heading: 'back0001' } }] }] },
    { type: 'heading', attrs: { level: 2, id: 'fight001' }, content: [{ type: 'text', text: 'Fight' }] },
  ],
};
const entry = (n: number, extra: Partial<PlanEntryPayload> = {}) => ({
  id: id(n),
  payload: { v: 1 as const, folderId: id(100), sort: n, type: 'scene' as const, title: `Entry ${n}`, doc, done: [], played: false, encounterId: null, placeId: null, ...extra },
});

describe('what a save or a delete changed', () => {
  const item = <T>(id: string, payload: T) => ({ id, payload, handle: {} as ContentHandle, rekeyRequired: false, updatedAt: '' });
  const load: PlanningLoad = { folders: [item('f', { title: 'Old' }), item('g', {})], entries: [item('e', { title: 'Old' })], unreadable: 2 } as unknown as PlanningLoad;

  it('replaces or adds, and leaves the rest', () => {
    const renamed = withSavedFolder(load, { ...load.folders[0]!, updatedAt: 'new' });
    expect([renamed.folders.map(({ id, updatedAt }) => id + updatedAt), renamed.entries, renamed.unreadable]).toEqual([['g', 'fnew'], load.entries, 2]);
    expect(withSavedFolder(load, { ...load.folders[0]!, id: 'h' }).folders).toHaveLength(3);
    expect(withSavedEntry(load, { ...load.entries[0]!, updatedAt: 'new' }).entries.map(({ updatedAt }) => updatedAt)).toEqual(['new']);
  });

  it('takes out what was deleted', () => {
    expect(withoutItem(load, 'f').folders.map(({ id }) => id)).toEqual(['g']);
    expect(withoutItem(load, 'e')).toEqual({ ...load, entries: [] });
  });
});

describe('plan documents', () => {
  it('keeps heading ids and plan links', () => {
    expect(parsePlanDoc(doc)).toEqual(doc);
    expect(planHeadings(doc).map((heading) => heading.id)).toEqual(['gate0001', 'fight001']);
    expect(planLinks(doc)).toEqual([{ entry: id(2), heading: 'back0001' }]);
  });
  it('rejects foreign nodes, marks and bad ids', () => {
    expect(parsePlanDoc({ type: 'doc', content: [{ type: 'heading', attrs: { level: 2, id: 'BAD' } }] })).toBeNull();
    expect(parsePlanDoc({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'wikiLink', attrs: { id: id(1) } }] }] }] })).toBeNull();
    expect(parsePlanDoc({ type: 'doc', content: [{ type: 'codeBlock' }] })).toBeNull();
  });
  it('gives headings stable, unique ids', () => {
    let n = 0;
    const fresh = { type: 'doc' as const, content: [{ type: 'heading', attrs: { level: 1 } }, { type: 'heading', attrs: { level: 1, id: 'gate0001' } }, { type: 'heading', attrs: { level: 1, id: 'gate0001' } }] };
    const fixed = ensureHeadingIds(fresh, () => `new${String(n++).padStart(5, '0')}`);
    expect(fixed.content.map((node) => node.attrs?.id)).toEqual(['new00000', 'gate0001', 'new00001']);
    expect(newHeadingId()).toMatch(/^[0-9a-z]{8}$/);
  });
});

describe('plan payloads', () => {
  it('parses folders and entries strictly', () => {
    expect(parsePlanFolder({ v: 1, title: ' Session 4 ', plannedDate: '2026-12-19', sort: 0 })?.title).toBe('Session 4');
    expect(parsePlanFolder({ v: 1, title: 'Ideas', plannedDate: null, sort: 1 })).not.toBeNull();
    expect(parsePlanFolder({ v: 1, title: 'X', plannedDate: '2026-02-30', sort: 0 })).toBeNull();
    expect(parsePlanFolder({ v: 1, title: 'X', plannedDate: null, sort: 0, picture: 'banner-coast' })?.picture).toBe('banner-coast');
    expect(parsePlanFolder({ v: 1, title: 'X', plannedDate: null, sort: 0, picture: '../etc' })).toBeNull();
    expect(planDay('2027-01-09').getDate()).toBe(9);
    expect(parsePlanEntry(entry(1).payload)).toEqual(entry(1).payload);
    expect(parsePlanEntry({ ...entry(1).payload, ai: true })?.ai).toBe('generated');
    expect(parsePlanEntry({ ...entry(1).payload, ai: 'yes' })).toBeNull();
    expect(parsePlanEntry({ ...entry(1).payload, type: 'boss' })).toBeNull();
    expect(parsePlanEntry({ ...entry(1).payload, done: ['nope'] })).toBeNull();
    expect(parseContentPayload(PLANNING_CONTENT, 'plan_entry', entry(1).payload).ok).toBe(true);
    expect(isPlanDate('2026-12-31')).toBe(true);
  });
});

describe('plan order', () => {
  const folder = (n: number, plannedDate: string | null, sort = 0) => ({ id: id(n), payload: { v: 1 as const, title: `F${n}`, plannedDate, sort } });
  const folders = [folder(1, null, 0), folder(2, '2026-12-20'), folder(3, '2026-12-13'), folder(4, null, -1)];
  it('sorts folders by date with the newest first, collections last', () => {
    expect(sortFolders(folders).map((item) => item.id)).toEqual([id(2), id(3), id(1), id(4)]);
    expect(sortFolders([folder(1, '2026-12-13', 0), folder(2, '2026-12-13', 1)]).map((item) => item.id)).toEqual([id(2), id(1)]);
    expect(nextFolder(folders, id(3))?.id).toBe(id(2));
    expect(nextFolder(folders, id(2))).toBeNull();
    expect(nextFolder(folders, id(1))).toBeNull();
  });
  it('moves entries up and down', () => {
    const list = [entry(1), entry(2), entry(3)];
    const up = moveSort(list, id(3), -1)!;
    expect(sortEntries(list.map((item) => (item.id === id(3) ? { ...item, payload: { ...item.payload, sort: up } } : item))).map((item) => item.id)).toEqual([id(1), id(3), id(2)]);
    const top = moveSort(list, id(2), -1)!;
    expect(top).toBeLessThan(1);
    expect(moveSort(list, id(1), -1)).toBeNull();
    expect(moveSort(list, id(3), 1)).toBeNull();
    expect(endSort(list)).toBe(4);
  });
  it('finds open entries, backlinks and progress', () => {
    const list = [entry(1, { played: true }), entry(2, { doc: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2, id: 'back0001' }, content: [{ type: 'text', text: 'Back door' }] }] } }), entry(3)];
    expect(openEntries(list, id(100)).map((item) => item.id)).toEqual([id(2), id(3)]);
    expect(backlinks(list).get(`${id(2)}#back0001`)?.map((item) => item.entryId)).toEqual([id(1), id(3)]);
    expect(progress({ ...entry(1).payload, done: ['gate0001', 'gone0001'] })).toEqual({ done: 1, total: 2 });
  });
});
