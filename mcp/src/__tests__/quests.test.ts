/** Changing the DM part of a quest (plan 20261222_plan_assistant_gaps.md, step 5) */
import { describe, expect, it } from 'vitest';
import { parseQuestUpdate, questText, updatedQuest } from '../tools/quests';
import type { OpenQuest } from '../../../src/lib/quests';
import type { WorldNode } from '../../../src/lib/world';
import { HIDDEN_LINK } from '../../../src/lib/world/links';

const [MILL, WITCH, PARTY] = ['01a240e4-26d7-79b3-b850-bfdd13a7bc1d', '01a240ba-49b1-7b35-aa51-8d1cce39a2ff', '01a240ba-49b1-7b35-aa51-8d1cce39a2fe'];
const node = (id: string, title: string, visibility: string) => ({ id, visibility, payload: { title } }) as unknown as WorldNode;
const nodes = [node(MILL, 'Mill', 'party'), node(WITCH, 'Reed Witch', 'gm')];
const quest = (over: object = {}, visibility = 'party'): OpenQuest =>
  ({
    id: 'q1',
    visibility,
    handle: {},
    fragments: [],
    payload: { title: 'The mill', summary: '', text: 'Find the miller.', status: 'active', share: 'party', origin: { worldId: null, text: '' }, involved: [{ ref: `party:${PARTY}`, name: 'Lanterns', role: 'support' }, { ref: `world:${MILL}`, name: 'Mill', role: 'support' }], objectives: [], reward: { xp: 0, text: '' }, ...over },
    secret: { handle: {}, payload: { v: 1, questId: 'q1', notes: 'The miller hides.', objectives: [{ id: 'o1', text: 'Find the key', state: 'done' }] } },
  }) as unknown as OpenQuest;

describe('quest_update', () => {
  it('reads strictly', () => {
    expect(parseQuestUpdate({ dmNotes: '', involvedIds: [] })).toEqual({ notes: '', supporters: [] });
    expect(() => parseQuestUpdate({})).toThrow(/what changes/);
    expect(() => parseQuestUpdate({ dmNotes: 'a', appendDmNotes: 'b' })).toThrow(/either/);
    expect(() => parseQuestUpdate({ rivalIds: ['the witch'] })).toThrow(/world_list/);
  });

  it('changes only what is named and keeps the state of objectives that stay', () => {
    const same = updatedQuest(quest(), {}, nodes);
    expect(same).toEqual({ notes: 'The miller hides.', hidden: [{ id: 'o1', text: 'Find the key', state: 'done' }], involved: quest().payload.involved });
    const next = updatedQuest(quest(), { appendNotes: 'He fears the river.', hidden: ['Talk to the ferryman', 'Find the key'] }, nodes);
    expect(next.notes).toBe('The miller hides.\n\nHe fears the river.');
    expect(next.hidden.map(({ text, state }) => [text, state])).toEqual([['Talk to the ferryman', 'open'], ['Find the key', 'done']]);
    expect(updatedQuest(quest(), { notes: 'New.' }, nodes).notes).toBe('New.');
  });

  it('replaces world nodes, keeps parties and moves a node between the sides', () => {
    expect(updatedQuest(quest(), { supporters: [] }, nodes).involved.map((entry) => entry.name)).toEqual(['Lanterns']);
    expect(updatedQuest(quest(), { rivals: [MILL] }, nodes).involved.map((entry) => [entry.name, entry.role])).toEqual([['Lanterns', 'support'], ['Mill', 'rival']]);
    expect(() => updatedQuest(quest(), { rivals: [PARTY] }, nodes)).toThrow(/world register/);
  });

  it('never shows players of a released quest a name they do not know', () => {
    expect(() => updatedQuest(quest(), { rivals: [WITCH] }, nodes)).toThrow(/Reed Witch/);
    expect(updatedQuest(quest({ status: 'draft' }, 'gm'), { rivals: [WITCH] }, nodes).involved).toHaveLength(3);
  });

  it('shows who is involved', () => {
    expect(questText(quest())).toContain(`Involved: Lanterns [party:${PARTY}], Mill [world:${MILL}]`);
  });

  it('names an unknown origin in words, not as a mention', () => {
    const text = questText(quest({ origin: { worldId: HIDDEN_LINK, text: '' } }));
    expect(text).toContain('Origin: a place, organization or person the reader does not know');
    expect(text).not.toContain(HIDDEN_LINK);
  });
});
