/**
 * What a run asks for before it stores something, the note under it shows
 * too: a row that is in the one and not in the other could be confirmed
 * nowhere, and would hold up the rest for ever.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ContentHandle } from '../../campaignContent/client';
import { documentRows, type OpenDocument } from '../../documents';
import { mapRows, type OpenMap } from '../../maps/marksStore';
import { questRows, type OpenQuest } from '../../quests';
import { boardRows, type OpenBoard } from '../../quests/places';
import { shopRows, type OpenShop } from '../../shops';
import { articleRows, type OpenWikiItem } from '../../wiki/store';
import { nodeRows, whereaboutsRows, type OpenWhereabouts, type WorldNode } from '../../world';

const row = (id: string) => ({ id, handle: { id } as ContentHandle, payload: {} });
/** Where the handles of an opened thing stand, with their ids, however deep they lie: `secret.others[].handle` */
function handlesIn(value: unknown, at = ''): [path: string, id: string][] {
  if (typeof value !== 'object' || value === null) return [];
  if (Array.isArray(value)) return value.flatMap((inner) => handlesIn(inner, `${at}[]`));
  return Object.entries(value).flatMap(([key, inner]) => {
    const path = at ? `${at}.${key}` : key;
    return key === 'handle' ? [[path, (inner as ContentHandle).id] as [string, string]] : handlesIn(inner, path);
  });
}

const idsOf = (rows: readonly (ContentHandle | null | undefined)[]) => rows.flatMap((handle) => (handle ? [handle.id] : []));

/** What an opened thing says about itself, no rows of its own */
type Plain = 'payload' | 'record' | 'stored' | 'whereabouts';
/** The same paths, read off the type: a type that gets another row stops the type check at its list below. `Left` levels are looked at */
type HandlePaths<T, Left extends number = 4, At extends string = ''> = T extends string | number | boolean | Uint8Array | null | undefined
  ? never
  : T extends ContentHandle
    ? At
    : [Left] extends [0]
      ? never
      : T extends readonly unknown[]
        ? HandlePaths<T[number], Less[Left], `${At}[]`>
        : { [K in Exclude<keyof T, Plain> & string]-?: HandlePaths<T[K], Less[Left], At extends '' ? K : `${At}.${K}`> }[Exclude<keyof T, Plain> & string];
type Less = [0, 0, 1, 2, 3] & Record<number, number>;
const paths = <T>(list: Record<HandlePaths<T>, true>): string[] => Object.keys(list);

const quest = { ...row('quest'), secret: { ...row('secret'), others: [row('other')], kept: [row('kept')] }, veilRow: row('veil'), fragments: [row('passage')] } as unknown as OpenQuest;
const document = { ...row('outside'), inside: { state: 'open', row: row('inside'), fragments: [row('passage')] }, place: row('place'), secret: row('secret') } as unknown as OpenDocument;
const map = { id: 'map', map: row('map'), secret: { ...row('secret'), others: [row('other')] } } as unknown as OpenMap;
const board = { ...row('board'), placeRow: row('place') } as unknown as OpenBoard;
const shop = { ...row('shop'), secret: row('secret') } as unknown as OpenShop;
const node = { ...row('node'), links: { ...row('links'), others: [row('other')] }, tieRows: { party: [row('ties')], gm: [row('hidden-ties')] } } as unknown as WorldNode;
const whereabouts = { ...row('open'), hidden: row('hidden') } as unknown as OpenWhereabouts;
const article = { ...row('article'), fragments: [row('passage')] } as unknown as OpenWikiItem;

const ROWS = {
  quest: paths<OpenQuest>({ handle: true, 'secret.handle': true, 'secret.others[].handle': true, 'secret.kept[].handle': true, 'veilRow.handle': true, 'fragments[].handle': true }),
  document: paths<OpenDocument>({ handle: true, 'inside.row.handle': true, 'inside.fragments[].handle': true, 'secret.handle': true, 'place.handle': true }),
  map: paths<OpenMap>({ 'map.handle': true, 'secret.handle': true, 'secret.others[].handle': true }),
  board: paths<OpenBoard>({ handle: true, 'placeRow.handle': true }),
  shop: paths<OpenShop>({ handle: true, 'secret.handle': true }),
  node: paths<WorldNode>({ handle: true, 'links.handle': true, 'links.others[].handle': true, 'tieRows.party[].handle': true, 'tieRows.gm[].handle': true }),
  whereabouts: paths<OpenWhereabouts>({ handle: true, 'hidden.handle': true }),
  article: paths<OpenWikiItem>({ handle: true, 'fragments[].handle': true }),
};

const COMPONENTS = new URL('../../../components/', import.meta.url);

describe('the rows of a note', () => {
  it.each([
    ['questRows(quest)', 'quests/QuestDetails.tsx', quest, ROWS.quest, questRows(quest)],
    ['documentRows(current)', 'documents/DocumentsApp.tsx', document, ROWS.document, documentRows(document)],
    ['mapRows(item.open)', 'maps/OpenMapPage.tsx', map, ROWS.map, mapRows(map)],
    ['boardRows(draft.board)', 'quests/BoardForm.tsx', board, ROWS.board, boardRows(board)],
    ['shopRows(current)', 'shops/ShopsApp.tsx', shop, ROWS.shop, shopRows(shop)],
    ['...nodeRows(node)', 'world/WorldEntry.tsx', node, ROWS.node, nodeRows(node)],
    ['whereaboutsRows(loaded.stored)', 'world/WhereaboutsEditor.tsx', whereabouts, ROWS.whereabouts, whereaboutsRows(whereabouts)],
    ['articleRows(shown)', 'codex/CodexApp.tsx', article, ROWS.article, articleRows(article)],
    ['fragments.get(entry.id)', 'journal/JournalApp.tsx', null, [], []],
  ])('are all there are: %s', (call, view, item, known, rows) => {
    const handles = handlesIn(item);
    // The example has every row its type can have
    expect([...new Set(handles.map(([path]) => path))].sort()).toEqual([...known].sort());
    expect(idsOf(rows).sort()).toEqual(handles.map(([, id]) => id).sort());
    const notes = readFileSync(new URL(view, COMPONENTS), 'utf8').match(/<FormerNote rows=\{.*/g) ?? [];
    expect(notes.some((note) => note.includes(call))).toBe(true);
  });
});
