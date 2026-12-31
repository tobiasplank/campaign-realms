import { describe, expect, it } from 'vitest';
import { buildWorldGraph } from '../../../src/lib/world';
import { NO_TIES, type WorldTies } from '../../../src/lib/world/ties';
import { buildWorldView } from '../../../src/lib/world/views';
import { describeNodes, describeTree, registerOf } from '../tools/world';
import { findDuplicate, parseWorldItems, planWorld, sameName } from '../tools/worldPlan';
import type { WorldNode } from '../../../src/lib/world';

const node = (id: string, title: string, type: WorldNode['payload']['type'], parentId: string | null = null): WorldNode => ({
  id,
  visibility: 'gm',
  updatedAt: '2026-12-15T10:00:00Z',
  payload: { v: 1, title, type, parentId, summary: '', wikiId: null },
});

describe('world register tools (plan MCP server, M1)', () => {
  it('compares names without case, accents and extra spaces', () => {
    expect(sameName('Grauwasser', ' grauwasser ')).toBe(true);
    expect(sameName('Café  Nord', 'cafe nord')).toBe(true);
    expect(sameName('Nord', 'Süd')).toBe(false);
  });

  it('finds a duplicate only in the same kind', () => {
    const nodes = [node('a', 'Greywater', 'city'), node('b', 'The Guild', 'organization')];
    expect(findDuplicate(nodes, 'greywater', 'village')?.id).toBe('a');
    expect(findDuplicate(nodes, 'Greywater', 'person')).toBeNull();
    expect(findDuplicate(nodes, 'the guild', 'military')?.id).toBe('b');
  });

  it('describes entries with id, type, readers and what they belong to', () => {
    const nodes = [node('a', 'Aldmere', 'continent'), node('b', 'Greywater', 'city', 'a')];
    expect(describeNodes(nodes, registerOf(nodes, [], true))).toBe('- a "Aldmere" (continent, gm)\n- b "Greywater" (city, gm); in "Aldmere" a');
  });
});

const tied = (id: string, title: string, type: WorldNode['payload']['type'], ties: Partial<WorldTies>, visibility: 'gm' | 'party' = 'party'): WorldNode => ({ ...node(id, title, type), visibility, ties: { ...NO_TIES, ...ties } });

describe('the register as trees', () => {
  const nodes = [
    { ...node('land', 'The coast', 'region'), visibility: 'party' as const },
    { ...node('city', 'Greyport', 'city', 'land'), visibility: 'party' as const },
    { ...node('lair', 'Cellar', 'building'), visibility: 'gm' as const },
    tied('guard', 'Harbour guard', 'military', { places: ['city'], seat: 'city', ranks: ['Captain', 'Spy'] }),
    tied('ring', 'Smugglers', 'tribe', {}, 'gm'),
    tied('holt', 'Marek Holt', 'person', { places: ['city', 'lair'], member: [{ id: 'guard', rank: 'Captain' }, { id: 'ring' }] }),
    tied('vey', 'Vey', 'person', { places: ['city'], member: [{ id: 'guard', rank: 'Spy', secret: true }] }),
  ];
  const mira = { id: 'mira', name: 'Mira', placeId: 'city', ties: { ...NO_TIES, member: [{ id: 'guard' }] } };
  const shown = (view: 'geographic' | 'organizational', isDm = true) => {
    const { tree, loose } = buildWorldView(buildWorldGraph(nodes, 'en'), [mira], view, 'en');
    return describeTree(tree, loose, registerOf(nodes, [mira], isDm)).split('\n');
  };

  it('show places inside places with who is there, and mark what only DMs know', () => {
    expect(shown('geographic')).toEqual([
      '- lair "Cellar" (building, gm)',
      `  - holt "Marek Holt" (person, party); at "Greyport" city; member of "Harbour guard" guard (rank "Captain"), "Smugglers" ring (known to DMs only) [that it belongs here is known to DMs only]`,
      '- land "The coast" (region, party)',
      '  - city "Greyport" (city, party)',
      '    - holt "Marek Holt" (person, party), see above',
      '    - @[character:mira] "Mira" (player character); member of "Harbour guard" guard',
      '    - vey "Vey" (person, party); member of "Harbour guard" guard (rank "Spy", known to DMs only)',
    ]);
  });

  it('show organizations with their members by rank', () => {
    const lines = shown('organizational');
    expect(lines[0]).toBe('- guard "Harbour guard" (military, party); at "Greyport" city (seat); ranks, highest first: "Captain", "Spy" (known to DMs only)');
    expect(lines[1]).toMatch(/^ {2}- holt "Marek Holt" \(person, party, rank "Captain"\)/);
    expect(lines[2]).toMatch(/^ {2}- vey .*rank "Spy".*\[that it belongs here is known to DMs only\]$/);
    expect(lines[3]).toMatch(/^ {2}- @\[character:mira\]/);
  });
});

describe('saving many entries at once', () => {
  const [CITY, LAIR, GUARD, HOLT] = [1, 2, 3, 4].map((n) => `01900000-0000-7000-8000-00000000000${n}`);
  const stored = [{ ...node(CITY, 'Greyport', 'city'), visibility: 'party' as const, stored: { parentId: null, wikiId: null } }, { ...node(LAIR, 'Cellar', 'building'), stored: { parentId: null, wikiId: null } }];
  const plan = (entries: Record<string, unknown>[], nodes: WorldNode[] = stored, codex = true) => {
    const problems: string[] = [];
    const items = parseWorldItems(entries, problems, (at) => `entries[${at}]`);
    const made = planWorld(items, { nodes, bearers: nodes, readers: (id) => nodes.find((entry) => entry.id === id)?.visibility }, codex, 'generated', (at) => `entries[${at}]`);
    return { ...made, problems: [...problems, ...made.problems] };
  };

  it('writes what others name first, whatever the order', () => {
    const { entries, ids, problems, writes } = plan([
      { title: 'Marek Holt', type: 'person', places: ['mill'], memberOf: [{ id: 'guard', rank: 'Captain' }], visibility: 'party' },
      { key: 'guard', title: 'Harbour guard', type: 'military', places: [CITY], ranks: ['Captain'], visibility: 'party', article: '# Guard' },
      { key: 'mill', title: 'Old mill', type: 'building', parentId: CITY, visibility: 'party' },
    ]);
    expect(problems).toEqual([]);
    expect(entries.map(({ input }) => input?.title)).toEqual(['Old mill', 'Harbour guard', 'Marek Holt']);
    expect(entries[1].input).toMatchObject({ ties: { places: [CITY], seat: CITY, ranks: ['Captain'] }, wikiId: entries[1].article?.id });
    expect(entries[2].input?.ties).toMatchObject({ places: [ids.get('mill')], member: [{ id: ids.get('guard'), rank: 'Captain' }] });
    expect(writes).toBe(4);
  });

  it('reuses an entry of the same name and changes one named by id only where told', () => {
    const { entries, writes } = plan([{ key: 'port', title: 'greyport', type: 'village' }, { id: LAIR, parentId: 'port' }]);
    expect(entries.find(({ how }) => how === 'reused')?.id).toBe(CITY);
    expect(entries.find(({ how }) => how === 'changed')?.input).toMatchObject({ title: 'Cellar', type: 'building', parentId: CITY, visibility: 'gm' });
    expect(writes).toBe(1);
  });

  it('refuses the whole call for one mistake', () => {
    const wrong = (entries: Record<string, unknown>[], codex = true) => plan(entries, stored, codex).problems;
    const base = { title: 'X', type: 'building' };
    expect(wrong([{ ...base, parentId: 'nowhere' }])[0]).toMatch(/unknown world keys nowhere/);
    expect(wrong([{ ...base, parentId: GUARD }])[0]).toMatch(/not in the world register/);
    expect(wrong([{ ...base, memberOf: [{ id: CITY }] }])[0]).toMatch(/is nothing a place has/);
    expect(wrong([{ title: 'X', type: 'person', memberOf: [{ id: CITY }] }])[0]).toMatch(/must name an organization/);
    expect(wrong([{ key: 'a', title: 'A', type: 'region', parentId: 'b' }, { key: 'b', title: 'B', type: 'region', parentId: 'a' }]).join()).toMatch(/lie in itself/);
    expect(wrong([{ id: CITY, visibility: 'gm' }])[0]).toMatch(/changed in the app/);
    expect(wrong([{ id: CITY, type: 'person' }])[0]).toMatch(/can't become/);
    expect(wrong([{ ...base, article: 'x' }], false)[0]).toMatch(/module "codex"/);
    expect(wrong([{ title: 'X', type: 'person', memberOf: [{ id: GUARD, secret: true }] }])[0]).toMatch(/app/);
  });

  it('never lets an entry for all members name something for DMs only', () => {
    expect(plan([{ title: 'Mill', type: 'building', parentId: LAIR, visibility: 'party' }]).problems).toHaveLength(1);
    expect(plan([{ title: 'Holt', type: 'person', places: [LAIR], visibility: 'party' }]).problems).toHaveLength(1);
    expect(plan([{ title: 'Holt', type: 'person', places: [LAIR] }]).problems).toEqual([]);
    expect(plan([{ key: 'ring', title: 'Smugglers', type: 'tribe' }, { title: 'Holt', type: 'person', memberOf: [{ id: 'ring' }], visibility: 'party' }]).problems).toHaveLength(1);
  });

  it('keeps what only DMs know of an entry when something else of it changes', () => {
    const ring = tied(GUARD, 'Smugglers', 'tribe', {}, 'gm');
    const member = [{ id: GUARD, secret: true as const }];
    const gm = { ties: { ...NO_TIES, member } };
    const holt = { ...tied(HOLT, 'Holt', 'person', { member }), stored: { parentId: null, wikiId: null }, tieRows: { party: [], gm: [gm] } } as unknown as WorldNode;
    const { entries, problems } = plan([{ id: HOLT, memberOf: [], places: [CITY] }], [...stored, ring, holt]);
    expect(entries[0].input?.ties).toMatchObject({ places: [CITY], member });
    expect(problems).toEqual([]);
  });
});
