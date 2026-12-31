/** Publishing several release notes at once from the admin console */
import type { APIContext } from 'astro';
import { beforeEach, expect, it, vi } from 'vitest';
import { PATCH } from '../../../pages/api/admin/releases';
import { RELEASE_PROPOSALS } from '../catalog';
import { missingParts, parseNoteContent, type NoteContent } from '../notes';

type Row = { id: string; draft: unknown; published: unknown; revision: number };
const table = vi.hoisted(() => ({ rows: new Map<string, { id: string; draft: unknown; published: unknown; revision: number }>(), broken: '', denied: false, forget: vi.fn(), log: vi.fn() }));

/** The table as the route uses it: rows change only when the revision still fits */
const db = {
  from: () => ({
    select: () => ({ order: () => ({ limit: async () => ({ data: [...table.rows.values()], error: null }) }) }),
    insert: (values: Row) => ({ select: () => ({ maybeSingle: async () => {
      if (table.broken === values.id) return { data: null, error: { code: 'XX000' } };
      if (table.rows.has(values.id)) return { data: null, error: { code: '23505' } };
      const row = { ...values, revision: 1 };
      table.rows.set(row.id, row);
      return { data: row, error: null };
    } }) }),
    update: (values: Partial<Row>) => ({ eq: (_: string, id: string) => ({ eq: (_: string, revision: number) => ({ select: () => ({ maybeSingle: async () => {
      const row = table.rows.get(id);
      if (!row || row.revision !== revision) return { data: null, error: null };
      const next = { ...row, ...values };
      table.rows.set(id, next);
      return { data: next, error: null };
    } }) }) }) }),
  }),
  storage: { from: () => ({ list: async () => ({ data: [], error: null }) }) },
};
vi.mock('../../auth/admin', () => ({ adminRequest: async () => (table.denied ? { ok: false, response: new Response('{}', { status: 403 }) } : { ok: true, db, userId: 'mira', locale: 'en' }) }));
vi.mock('../../audit', () => ({ getClientIp: () => null, logAdminAction: table.log }));
vi.mock('../store', () => ({ forgetReleaseNotes: table.forget }));

const full: NoteContent = { version: null, audience: 'all', highlight: false, area: 'quests', title: { en: 'Boards', de: 'Bretter' }, points: [{ en: 'One.', de: 'Eins.' }], art: 'banner-forest' };
const publish = async (notes: unknown) => {
  const request = new Request('https://realm.example/api', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notes }) });
  const answer = (await PATCH({ request, locals: { locale: 'en' } } as unknown as APIContext)) as Response;
  return { status: answer.status, body: (await answer.json()) as { notes: { id: string; draft: unknown }[]; failed: { id: string; error: string }[] } };
};

beforeEach(() => {
  vi.clearAllMocks();
  table.rows.clear();
  Object.assign(table, { broken: '', denied: false });
});

it('publishes drafts and proposals and leaves what is incomplete or changed meanwhile', async () => {
  const [proposal, other] = [...RELEASE_PROPOSALS.keys()];
  table.rows.set('20260101-draft', { id: '20260101-draft', draft: full, published: null, revision: 2 });
  table.rows.set('20260102-gap', { id: '20260102-gap', draft: { ...full, title: { en: 'Boards', de: '' } }, published: null, revision: 1 });
  table.rows.set('20260103-changed', { id: '20260103-changed', draft: full, published: null, revision: 5 });
  table.rows.set('20260104-online', { id: '20260104-online', draft: null, published: full, revision: 1 });
  table.broken = other ?? '';
  const { status, body } = await publish([
    { id: '20260101-draft', revision: 2 },
    { id: '20260102-gap', revision: 1 },
    { id: '20260103-changed', revision: 4 },
    { id: '20260104-online', revision: 1 },
    { id: proposal, revision: 0 },
    { id: other, revision: 0 },
  ]);
  expect(status).toBe(200);
  expect(body.notes.map(({ id }) => id).sort()).toEqual(['20260101-draft', proposal].sort());
  expect(body.failed.map(({ id }) => id).sort()).toEqual(['20260102-gap', '20260103-changed', '20260104-online', other].sort());
  expect(table.rows.get('20260101-draft')).toMatchObject({ draft: null, published: full, revision: 3 });
  expect(table.rows.get('20260102-gap')).toMatchObject({ published: null, revision: 1 });
  expect(table.log).toHaveBeenCalledTimes(2);
  expect(table.forget).toHaveBeenCalled();
});

it('asks for the admin right and refuses anything but a list of notes', async () => {
  for (const notes of [[], {}, [{ id: 'x', revision: 0 }], [{ id: '20260101-a', revision: -1 }], [{ id: '20260101-a', revision: 0, content: full }], [{ id: '20260101-a', revision: 0 }, { id: '20260101-a', revision: 0 }]])
    expect((await publish(notes)).status).toBe(400);
  Object.assign(table, { denied: true });
  expect((await publish([{ id: '20260101-a', revision: 0 }])).status).toBe(403);
  expect(table.rows.size).toBe(0);
});

it('names what is missing exactly when a note cannot be published', () => {
  const image = { en: '/releases/20260101-a/en.webp' };
  const empty = { en: '', de: '' };
  const cases: [NoteContent, string[]][] = [
    [full, []],
    [{ ...full, title: { en: 'Boards', de: ' ' } }, ['title de']],
    [{ ...full, points: [] }, ['points de', 'points en']],
    [{ ...full, details: { en: '', de: 'So.' } }, ['details en']],
    [{ ...full, art: undefined, image, alt: { en: 'A board', de: '' } }, ['alt de']],
    [{ ...full, art: undefined }, ['picture']],
    [{ ...full, title: empty, art: undefined }, ['title de', 'title en', 'picture']],
  ];
  for (const [content, expected] of cases) {
    expect(missingParts(content).map((part) => ('language' in part ? `${part.field} ${part.language}` : part.field))).toEqual(expected);
    expect(parseNoteContent(JSON.parse(JSON.stringify(content))) !== null).toBe(expected.length === 0);
  }
});
