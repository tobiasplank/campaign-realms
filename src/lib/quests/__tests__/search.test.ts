import { describe, expect, it } from 'vitest';
import type { OpenQuest } from '..';
import type { QuestPayload } from '../quest';
import { findInQuest, type QuestNames } from '../search';

const A = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const B = '01a240e4-26d7-79b3-b850-bfdd13a7bc2e';
const C = '01a240e4-26d7-79b3-b850-bfdd13a7bc3f';

const payload: QuestPayload = {
  v: 1,
  title: 'The dark lighthouse',
  summary: 'Nobody keeps the fire.',
  text: `Ask @[world:${A}] at the pier. @[veil:${B}]`,
  status: 'active',
  origin: { worldId: A, text: '' },
  contractors: { parties: [B], characters: [] },
  involved: [{ ref: null, name: 'Brask', role: 'rival' }],
  objectives: [{ id: C, text: 'Enter the tower', state: 'open' }],
  reward: { xp: 0, coins: {}, items: [{ ref: 'srd:item:lantern', quantity: 1 }], text: 'A favour' },
  deadline: null,
};
const quest = (change: Partial<Pick<OpenQuest, 'secret' | 'fragments'>> = {}) => ({ payload, secret: null, fragments: [], ...change });
const names: QuestNames = {
  world: (id) => (id === A ? 'Harbour office' : null),
  party: (id) => (id === B ? 'The Northwatch' : null),
  character: () => null,
  mention: (ref) => (ref === `world:${A}` ? 'Harbour office' : '?'),
  item: () => 'Lantern',
};

describe('findInQuest', () => {
  it('names the place of the hit', () => {
    expect(findInQuest(quest(), 'LIGHT', names)).toEqual({ in: 'title' });
    expect(findInQuest(quest(), 'tower', names)).toEqual({ in: 'objective', text: 'Enter the tower' });
    expect(findInQuest(quest(), 'brask', names)).toEqual({ in: 'person', text: 'Brask' });
    expect(findInQuest(quest(), 'northwatch', names)).toEqual({ in: 'person', text: 'The Northwatch' });
    expect(findInQuest(quest(), 'pier', names)).toEqual({ in: 'text' });
    expect(findInQuest(quest(), 'lantern', names)).toEqual({ in: 'reward' });
  });

  it('wants every word, and prefers the place that holds them all', () => {
    expect(findInQuest(quest(), 'fire keeps', names)).toEqual({ in: 'summary' });
    expect(findInQuest(quest(), 'dark tower', names)).toEqual({ in: 'title' });
    expect(findInQuest(quest(), 'dark dragon', names)).toBeNull();
    expect(findInQuest(quest(), '  ', names)).toBeNull();
  });

  it('finds what only DM roles hold through their own rows, and no sign of a secret passage', () => {
    expect(findInQuest(quest(), 'veil', names)).toBeNull();
    expect(findInQuest(quest(), B, names)).toBeNull();
    const secret: OpenQuest['secret'] = { id: C, handle: null as unknown as NonNullable<OpenQuest['secret']>['handle'], payload: { v: 1, questId: A, notes: 'Paid by Brask to stay quiet', objectives: [{ id: B, text: 'Find the cellar', state: 'open' }] } };
    expect(findInQuest(quest({ secret }), 'cellar', names)).toEqual({ in: 'hidden', text: 'Find the cellar' });
    expect(findInQuest(quest({ secret }), 'quiet', names)).toEqual({ in: 'dmNotes' });
  });
});
