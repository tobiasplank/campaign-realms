import { describe, expect, it } from 'vitest';
import { buildWorldGraph, type WorldNode, type WorldTreeNode } from '..';
import type { WorldType } from '../node';
import { hiddenRanks, NO_TIES, tiesOf, type WorldTies } from '../ties';
import { buildWorldView, knownRanks, onlyKind, rankLevels, wayTo, type WorldCharacter } from '../views';

const TYPES: Record<string, WorldType> = { coast: 'region', haven: 'city', market: 'building', council: 'authority', watch: 'military', night: 'military', guild: 'organization', marek: 'person', tilda: 'person', orla: 'person', ilvar: 'person' };
const node = (id: string, parentId: string | null, ties?: Partial<WorldTies>): WorldNode => ({
  id,
  visibility: 'party',
  updatedAt: '',
  payload: { v: 1, title: id, type: TYPES[id], parentId, summary: '', wikiId: null },
  ties: tiesOf(ties ? [{ ...NO_TIES, ...ties }] : [], TYPES[id], parentId, (other) => TYPES[other]),
});
const edda: WorldCharacter = { id: 'edda', name: 'Edda', placeId: 'haven', ties: { ...NO_TIES, member: [{ id: 'watch', rank: 'Scout' }] } };
const bero: WorldCharacter = { id: 'bero', name: 'Bero', placeId: null, ties: NO_TIES };
const nodes = [
  node('coast', null),
  node('haven', 'coast'),
  node('market', 'haven'),
  node('council', 'haven'),
  node('watch', 'haven', { places: ['haven', 'market'], partOf: 'council', ranks: ['Captain', 'Scout', 'Guard'] }),
  node('night', null, { partOf: 'watch' }),
  node('guild', null),
  node('marek', 'haven', { member: [{ id: 'watch', rank: 'Captain' }] }),
  node('tilda', 'haven', { member: [{ id: 'guild', rank: 'Master' }, { id: 'council' }] }),
  node('orla', 'market', { member: [{ id: 'watch' }] }),
  node('ilvar', null),
];
const view = (kind: 'geographic' | 'organizational', list = nodes, characters = [edda, bero]) => buildWorldView(buildWorldGraph(list, 'en'), characters, kind, 'en');
const outline = (tree: readonly WorldTreeNode[]): unknown => tree.map((entry) => (entry.children.length > 0 ? { [entry.node.id]: outline(entry.children) } : entry.node.id));

describe('places and persons', () => {
  it('stand where they are, without organizations', () => {
    const { tree, loose } = view('geographic');
    expect(outline(tree)).toEqual([{ coast: [{ haven: ['edda', 'marek', { market: ['orla'] }, 'tilda'] }] }]);
    expect(loose.map(({ id }) => id)).toEqual(['bero', 'ilvar']);
  });

  it('keep a place that lies in an organization where that is', () => {
    expect(outline(view('geographic', [node('coast', null), node('council', 'coast'), node('market', 'council')], []).tree)).toEqual([{ coast: ['market'] }]);
  });
});

describe('organizations', () => {
  it('stand below each other, their members first and by rank', () => {
    const { tree, loose } = view('organizational');
    expect(outline(tree)).toEqual([{ council: ['tilda', { watch: ['marek', 'edda', 'orla', 'night'] }] }, { guild: ['tilda'] }]);
    expect(loose.map(({ id }) => id)).toEqual(['bero', 'ilvar']);
    expect(tree[1].children[0].membership).toEqual({ id: 'guild', rank: 'Master' });
  });

  it('show a rank nobody ordered after the ordered ones, and only ranks somebody has', () => {
    const watch = view('organizational', [...nodes, { ...node('ilvar', null, { member: [{ id: 'watch', rank: 'Cook' }] }), id: 'cook' }]).tree[0].children[1];
    expect(rankLevels(watch).map(({ rank, members }) => [rank, members.map((entry) => entry.node.id)])).toEqual([['Captain', ['marek']], ['Scout', ['edda']], ['Cook', ['cook']], [null, ['orla']]]);
  });
});

describe('the ranks proposed for an organization', () => {
  const watch = nodes[4];
  const cook = (more: object, visibility: 'party' | 'gm' = 'party') => ({ ...node('ilvar', null, { member: [{ id: 'watch', rank: 'Cook', ...more }] }), visibility });

  it('are its own and those its members bear', () => {
    expect(knownRanks(watch, [...nodes, cook({})])).toEqual(['Captain', 'Scout', 'Guard', 'Cook']);
  });

  it('hold what only DM roles know, which is told apart', () => {
    for (const hidden of [cook({ secret: true }), cook({}, 'gm')]) {
      expect(knownRanks(watch, [hidden])).toEqual(['Captain', 'Scout', 'Guard', 'Cook']);
      const isHidden = hiddenRanks(watch, [...nodes, hidden]);
      expect(knownRanks(watch, [hidden]).filter(isHidden)).toEqual(['Cook']);
      // Somebody else bears it openly
      expect(hiddenRanks(watch, [hidden, cook({})])('Cook')).toBe(false);
    }
  });
});

describe('a view', () => {
  it('is the same whether an entry names something the reader cannot open or nothing at all', () => {
    const bare = [node('orla', null), node('guild', null)];
    const naming = [node('orla', null, { places: ['gone'], member: [{ id: 'gone', rank: 'Hand' }] }), node('guild', null, { places: ['gone'], seat: 'gone', partOf: 'gone' })];
    for (const kind of ['geographic', 'organizational'] as const) {
      const [named, plain] = [view(kind, naming, []), view(kind, bare, [])];
      expect(outline(named.tree)).toEqual(outline(plain.tree));
      expect(named.loose.map(({ id }) => id)).toEqual(plain.loose.map(({ id }) => id));
      expect([...named.above]).toEqual([...plain.above]);
    }
  });

  it('names the way to an entry, for several the first', () => {
    expect(wayTo(view('geographic'), 'orla').map(({ id }) => id)).toEqual(['coast', 'haven', 'market']);
    expect(wayTo(view('organizational'), 'tilda').map(({ id }) => id)).toEqual(['guild']);
    expect(wayTo(view('organizational'), 'night').map(({ id }) => id)).toEqual(['council', 'watch']);
  });

  it('ends loops and shows everything in them once', () => {
    const { tree } = view('organizational', [node('watch', null, { partOf: 'night' }), node('night', null, { partOf: 'watch' })], []);
    expect(outline(tree)).toEqual([{ night: ['watch'] }]);
    expect(wayTo(view('organizational', [node('watch', null, { partOf: 'night' }), node('night', null, { partOf: 'watch' })], []), 'watch').map(({ id }) => id)).toEqual(['night']);
  });

  it('leaves only one kind and what it stands in', () => {
    expect(outline(onlyKind(view('geographic').tree, 'place'))).toEqual([{ coast: [{ haven: ['market'] }] }]);
    expect(outline(onlyKind(view('organizational').tree, 'group'))).toEqual([{ council: [{ watch: ['night'] }] }, 'guild']);
  });
});
