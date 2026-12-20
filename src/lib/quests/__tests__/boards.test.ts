import { describe, expect, it } from 'vitest';
import { isHere, questBoardOf, parseQuestBoard, parseWhereabouts, placeAudience, placeOfCharacter, showStorage, type WhereaboutsPayload } from '../board';
import { isReleased, parseQuest, parseQuestImage, questPaperOf, type QuestPayload } from '../quest';
import { parseShop } from '../../shops/shop';

const CITY = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const HILL = '01a240e4-26d7-79b3-b850-bfdd13a7bc2e';
const FOREST = '01a240e4-26d7-79b3-b850-bfdd13a7bc3f';
const PARTY = '01a240e4-26d7-79b3-b850-bfdd13a7bc4a';
const ANNA = '01a240e4-26d7-79b3-b850-bfdd13a7bc5b';
const BRAM = '01a240e4-26d7-79b3-b850-bfdd13a7bc6c';
const CORA = '01a240e4-26d7-79b3-b850-bfdd13a7bc7d';

const memberships = [
  { partyId: PARTY, characterId: ANNA, status: 'active' },
  { partyId: PARTY, characterId: BRAM, status: 'active' },
];

describe('quest boards', () => {
  it('parses boards strictly', () => {
    const board = { v: 1, name: ' Town board ', worldId: CITY.toUpperCase(), show: 'place' };
    expect(parseQuestBoard(board)).toEqual({ v: 1, name: 'Town board', worldId: CITY, show: 'place' });
    expect(parseQuestBoard({ ...board, audience: `c:${ANNA}` })?.audience).toBe(`c:${ANNA}`);
    expect(parseQuestBoard({ ...board, worldId: null, show: 'always' })?.worldId).toBeNull();
    expect(parseQuestBoard({ ...board, show: 'sometimes' })).toBeNull();
    expect(parseQuestBoard({ ...board, name: '  ' })).toBeNull();
    expect(parseQuestBoard({ ...board, extra: 1 })).toBeNull();
    expect(parseQuestBoard({ ...board, audience: 'everyone' })).toBeNull();
  });

  it('parses whereabouts strictly', () => {
    expect(parseWhereabouts({ v: 1, parties: { [PARTY]: CITY }, characters: { [CORA]: FOREST } })).toEqual({ v: 1, parties: { [PARTY]: CITY }, characters: { [CORA]: FOREST } });
    expect(parseWhereabouts({ v: 1, parties: { [PARTY]: 'city' }, characters: {} })).toBeNull();
    expect(parseWhereabouts({ v: 1, parties: {} })).toBeNull();
  });
});

describe('who is where', () => {
  const where: WhereaboutsPayload = { v: 1, parties: { [PARTY]: HILL }, characters: { [BRAM]: FOREST, [CORA]: CITY } };

  it('places characters by their own place, else by their party', () => {
    expect(placeOfCharacter(ANNA, where, memberships)).toBe(HILL);
    expect(placeOfCharacter(BRAM, where, memberships)).toBe(FOREST);
    expect(placeOfCharacter(CORA, where, memberships)).toBe(CITY);
    expect(placeOfCharacter(ANNA, where, [{ ...memberships[0], status: 'left' }])).toBeNull();
  });

  it('lets in the characters at a place or inside it, one by one', () => {
    // The hill lies inside the city: Anna (with the party) and Cora count, Bram split off to the forest
    expect(placeAudience(CITY, new Set([HILL]), [ANNA, BRAM, CORA], where, memberships)).toBe([`c:${ANNA}`, `c:${CORA}`].sort().join(' '));
    expect(placeAudience(HILL, new Set(), [ANNA, BRAM, CORA], where, memberships)).toBe(`c:${ANNA}`);
    expect(placeAudience('01a240e4-26d7-79b3-b850-bfdd13a7bc8e', new Set(), [ANNA, BRAM, CORA], where, memberships)).toBe('gm');
  });

  it('stores boards and shops for their show rule', () => {
    const key = () => `c:${ANNA}`;
    expect(showStorage('hidden', CITY, key)).toEqual({ visibility: 'gm' });
    expect(showStorage('always', CITY, key)).toEqual({ visibility: 'party' });
    expect(showStorage('place', null, key)).toEqual({ visibility: 'party' });
    expect(showStorage('place', CITY, key)).toEqual({ visibility: 'selected', audience: `c:${ANNA}` });
  });

  it('marks boards at the reader’s place or above it', () => {
    expect(isHere(CITY, [CITY, HILL])).toBe(true);
    expect(isHere(FOREST, [CITY, HILL])).toBe(false);
    expect(isHere(null, [CITY])).toBe(false);
  });

  it('hands quests without a board over directly and hides those on boards out of sight', () => {
    const visible = new Set([CITY]);
    expect(questBoardOf(CITY, visible)).toBe(CITY);
    expect(questBoardOf(null, visible)).toBeNull();
    expect(questBoardOf(undefined, visible)).toBeNull();
    expect(questBoardOf(FOREST, visible)).toBeUndefined();
    expect(questBoardOf(CITY, new Set())).toBeUndefined();
  });
});

describe('quest paper, picture and board', () => {
  const quest = (change: Partial<QuestPayload> = {}): QuestPayload => ({
    v: 1,
    title: 'Wolves',
    summary: '',
    text: '',
    status: 'offered',
    origin: { worldId: null, text: '' },
    contractors: { parties: [], characters: [] },
    involved: [],
    objectives: [],
    reward: { xp: 0, coins: {}, items: [], text: '' },
    deadline: null,
    ...change,
  });
  const key = 'A'.repeat(43) + '=';

  it('reads paper, picture, board and place', () => {
    const full = quest({ paper: 'wanted', image: { source: 'upload', path: 'u1/pic.bin', key, ink: true }, board: HILL, place: `c:${ANNA}` });
    expect(parseQuest(full)).toEqual(full);
    expect(parseQuest(quest({ board: null }))?.board).toBeNull();
    expect(parseQuest(quest({ image: { source: 'npc', npcId: ANNA, ink: false } }))?.image).toEqual({ source: 'npc', npcId: ANNA, ink: false });
    expect(parseQuest({ ...quest(), paper: 'scroll' })).toBeNull();
    expect(parseQuest({ ...quest(), board: 'general' })).toBeNull();
    expect(parseQuest({ ...quest(), place: 'everyone' })).toBeNull();
  });

  it('rejects pictures with bad paths or keys', () => {
    expect(parseQuestImage({ source: 'upload', path: '../x', key, ink: true })).toBeNull();
    expect(parseQuestImage({ source: 'upload', path: 'a/b.bin', key: 'short', ink: true })).toBeNull();
    expect(parseQuestImage({ source: 'upload', path: 'a/b.bin', key })).toBeNull();
    expect(parseQuestImage({ source: 'npc', npcId: 'x', ink: true })).toBeNull();
  });

  it('defaults the paper by category', () => {
    expect(questPaperOf({})).toBe('charter');
    expect(questPaperOf({ category: 'side' })).toBe('notice');
    expect(questPaperOf({ category: 'side', paper: 'letter' })).toBe('letter');
  });

  it('counts a quest offered by place as released while nobody is there', () => {
    expect(isReleased({ status: 'offered', share: 'party', place: 'gm' }, 'gm')).toBe(true);
    expect(isReleased({ status: 'offered', share: 'party' }, 'gm')).toBe(false);
    expect(isReleased({ status: 'offered' }, 'gm')).toBe(false);
  });
});

describe('shop show rule', () => {
  it('keeps the rule and rejects unknown ones', () => {
    const shop = {
      v: 1,
      name: 'Smithy',
      description: '',
      worldId: CITY,
      merchant: { worldId: null, name: 'Hilde' },
      open: true,
      factor: 100,
      buyback: 50,
      adjustments: [],
      haggle: { enabled: false, dc: 15 },
      stock: [],
    };
    expect(parseShop(shop)?.show).toBeUndefined();
    expect(parseShop({ ...shop, show: 'place' })?.show).toBe('place');
    expect(parseShop({ ...shop, show: 'nowhere' })).toBeNull();
  });
});
