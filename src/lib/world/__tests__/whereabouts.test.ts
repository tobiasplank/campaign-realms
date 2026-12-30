import { describe, expect, it } from 'vitest';
import { EMPTY_WHEREABOUTS, parseWhereabouts, placeOfCharacter, sharedPlace, withCharacterPlace, withPartyPlace, type WhereaboutsPayload } from '../whereabouts';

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

describe('whereabouts', () => {
  it('parses whereabouts strictly', () => {
    expect(parseWhereabouts({ v: 1, parties: { [PARTY]: CITY.toUpperCase() }, characters: { [CORA]: FOREST } })).toEqual({ v: 1, parties: { [PARTY]: CITY }, characters: { [CORA]: FOREST } });
    expect(parseWhereabouts({ v: 1, parties: { [PARTY]: 'city' }, characters: {} })).toBeNull();
    expect(parseWhereabouts({ v: 1, parties: {} })).toBeNull();
    expect(parseWhereabouts({ v: 2, parties: {}, characters: {} })).toBeNull();
    expect(parseWhereabouts({ v: 1, parties: {}, characters: {}, extra: true })).toBeNull();
  });

  it('names the place characters share only while they are together', () => {
    const together: WhereaboutsPayload = { v: 1, parties: { [PARTY]: HILL }, characters: {} };
    expect(sharedPlace([ANNA, BRAM], together, memberships)).toBe(HILL);
    // Without a place set nobody is elsewhere
    expect(sharedPlace([ANNA, BRAM, CORA], together, memberships)).toBe(HILL);
    expect(sharedPlace([ANNA, BRAM], { ...together, characters: { [BRAM]: FOREST } }, memberships)).toBeNull();
    // Someone left for a place this reader is not told
    expect(sharedPlace([ANNA, BRAM], { ...together, apart: [BRAM] }, memberships)).toBeNull();
    expect(sharedPlace([ANNA], { ...together, apart: [BRAM] }, memberships)).toBe(HILL);
    expect(sharedPlace([ANNA], EMPTY_WHEREABOUTS, memberships)).toBeNull();
  });

  it('places characters by their own place, else by their party', () => {
    const where: WhereaboutsPayload = { v: 1, parties: { [PARTY]: HILL }, characters: { [BRAM]: FOREST, [CORA]: CITY } };
    expect(placeOfCharacter(ANNA, where, memberships)).toBe(HILL);
    expect(placeOfCharacter(BRAM, where, memberships)).toBe(FOREST);
    expect(placeOfCharacter(CORA, where, memberships)).toBe(CITY);
    expect(placeOfCharacter(ANNA, where, [{ ...memberships[0], status: 'left' }])).toBeNull();
  });

  it('sets and clears places without touching the stored value', () => {
    const party = withPartyPlace(EMPTY_WHEREABOUTS, PARTY, HILL);
    expect(party.parties).toEqual({ [PARTY]: HILL });
    expect(EMPTY_WHEREABOUTS.parties).toEqual({});
    const apart = withCharacterPlace(party, BRAM, FOREST);
    expect(placeOfCharacter(BRAM, apart, memberships)).toBe(FOREST);
    // Rejoining clears the own place: the character follows its party again
    expect(placeOfCharacter(BRAM, withCharacterPlace(apart, BRAM, null), memberships)).toBe(HILL);
    expect(withPartyPlace(party, PARTY, null).parties).toEqual({});
  });
});
