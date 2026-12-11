import { describe, expect, it } from 'vitest';
import { buildEncounterPayload, parseEncounterPayload, participantKey, type PreparedParticipant } from '../prepared';

const char = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const goblins: PreparedParticipant = { key: 'g1', source: 'srd', ref: 'goblin-warrior', count: 4, side: 'enemies' };
const bram: PreparedParticipant = { key: 'p1', source: 'pc', ref: char, count: 1, side: 'players' };

describe('encounter payload', () => {
  it('accepts a prepared encounter', () => {
    const payload = { v: 1, name: 'Ambush at the docks', notes: 'Night, fog.', participants: [goblins, bram] };
    expect(parseEncounterPayload(payload)).toEqual(payload);
  });

  it('rejects bad sources, counts, duplicates and unknown fields', () => {
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [{ ...goblins, ref: 'Not A Slug' }] })).toBeNull();
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [{ ...bram, count: 2 }] })).toBeNull();
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [{ ...goblins, count: 21 }] })).toBeNull();
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [bram, { ...bram, key: 'p2' }] })).toBeNull();
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [goblins, goblins] })).toBeNull();
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [], extra: true })).toBeNull();
    expect(parseEncounterPayload({ v: 1, name: '', participants: [] })).toBeNull();
  });

  it('builds a clean payload from the editor', () => {
    const built = buildEncounterPayload({ name: '  Docks  ', notes: '  ', participants: [{ ...goblins, count: 99, label: '  ' }, { ...bram, count: 3 }] });
    expect(built).toEqual({ v: 1, name: 'Docks', participants: [{ ...goblins, count: 20 }, bram] });
    expect(buildEncounterPayload({ name: ' ', notes: '', participants: [] })).toBeNull();
  });

  it('makes participant keys the parser accepts', () => {
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [{ ...goblins, key: participantKey() }] })).not.toBeNull();
  });
});
