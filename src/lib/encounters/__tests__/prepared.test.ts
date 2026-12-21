import { describe, expect, it } from 'vitest';
import { buildEncounterPayload, campCounts, draftOf, parseEncounterPayload, participantKey, type PreparedParticipant } from '../prepared';

const char = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const place = '01a24f67-bae7-77a8-bb61-c224b3b185b9';
const goblins: PreparedParticipant = { key: 'g1', source: 'srd', ref: 'goblin-warrior', count: 4, side: 'enemies' };
const bram: PreparedParticipant = { key: 'p1', source: 'pc', ref: char, count: 1, side: 'players' };

describe('encounter payload', () => {
  it('accepts a prepared encounter', () => {
    const payload = { v: 1, name: 'Ambush at the docks', dmNotes: 'Night, fog.', participants: [goblins, bram] };
    expect(parseEncounterPayload(payload)).toEqual(payload);
  });

  it('reads the assistant mark and keeps payloads without it (D5)', () => {
    const plain = { v: 1, name: 'Wolves', participants: [goblins] };
    expect(parseEncounterPayload({ ...plain, ai: true })).toEqual({ ...plain, ai: 'generated' });
    expect(parseEncounterPayload({ ...plain, ai: 'assisted' })).toEqual({ ...plain, ai: 'assisted' });
    expect(parseEncounterPayload(plain)).toEqual(plain);
    expect(parseEncounterPayload({ ...plain, ai: false })).toBeNull();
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

  it('builds a clean payload from the wizard', () => {
    const base = { description: '', dmNotes: '  ', location: null, tags: [] as string[], slides: [], loot: {}, lootMode: 'auto' as const, xp: null, pursuit: null, hideOpponents: false, hideKind: false };
    const built = buildEncounterPayload({ ...base, name: '  Docks  ', participants: [{ ...goblins, count: 99, label: '  ' }, { ...bram, count: 3 }] });
    expect(built).toEqual({ v: 1, name: 'Docks', participants: [{ ...goblins, count: 20 }, bram], lootMode: 'auto' });
    expect(buildEncounterPayload({ ...base, name: ' ', participants: [] })).toBeNull();
  });

  it('keeps the switch that hides opponents and whether players see their kind (G7, phase 8)', () => {
    const base = { description: '', dmNotes: '', location: null, tags: [] as string[], slides: [], loot: {}, lootMode: 'auto' as const, xp: null, pursuit: null, hideKind: false };
    expect(buildEncounterPayload({ ...base, name: 'Woods', participants: [goblins], hideOpponents: true, hideKind: true })).toEqual({ v: 1, name: 'Woods', participants: [goblins], lootMode: 'auto', hideOpponents: true, hideKind: true });
    expect(buildEncounterPayload({ ...base, name: 'Woods', participants: [goblins], hideOpponents: false, hideKind: true })).not.toHaveProperty('hideKind');
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [], hideOpponents: true, hideKind: true })).toMatchObject({ hideKind: true });
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [], hideKind: true })).toBeNull();
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [], hideOpponents: true, hideKind: false })).toBeNull();
    // New encounters show the kind, stored ones without the field keep it unknown
    expect(draftOf(null).hideKind).toBe(true);
    expect(draftOf({ v: 1, name: 'x', participants: [], hideOpponents: true }).hideKind).toBe(false);
    expect(buildEncounterPayload({ ...base, name: 'Woods', participants: [goblins], hideOpponents: true })).toEqual({ v: 1, name: 'Woods', participants: [goblins], lootMode: 'auto', hideOpponents: true });
    expect(buildEncounterPayload({ ...base, name: 'Woods', participants: [goblins], hideOpponents: false })).not.toHaveProperty('hideOpponents');
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [], hideOpponents: false })).toBeNull();
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [], hideOpponents: 'yes' })).toBeNull();
  });

  it('keeps description, notes, location and unique tags', () => {
    const built = buildEncounterPayload({
      name: 'Docks',
      description: ' Fog over the water. ',
      dmNotes: 'Goblins flee at half hit points.',
      location: `world:${place}`,
      tags: ['Chapter 2', ' chapter 2 ', '', 'Ambush'],
      slides: [],
      participants: [goblins],
      loot: {},
      lootMode: 'auto',
      xp: null,
      pursuit: null,
      hideOpponents: false,
      hideKind: false,
    });
    expect(built).toEqual({ v: 1, name: 'Docks', description: 'Fog over the water.', dmNotes: 'Goblins flee at half hit points.', location: `world:${place}`, tags: ['Chapter 2', 'Ambush'], participants: [goblins], lootMode: 'auto' });
  });

  it('reads older notes as DM notes', () => {
    expect(parseEncounterPayload({ v: 1, name: 'Old', notes: 'Secret', participants: [goblins] })).toEqual({ v: 1, name: 'Old', dmNotes: 'Secret', participants: [goblins] });
    expect(parseEncounterPayload({ v: 1, name: 'Old', notes: 'Secret', dmNotes: 'Other', participants: [] })).toBeNull();
  });

  it('rejects bad version 2 fields', () => {
    const ok = { v: 1, name: 'x', participants: [goblins] };
    expect(parseEncounterPayload({ ...ok, location: 'place:1' })).toBeNull();
    expect(parseEncounterPayload({ ...ok, tags: [] })).toBeNull();
    expect(parseEncounterPayload({ ...ok, tags: ['A', 'a'] })).toBeNull();
    expect(parseEncounterPayload({ ...ok, playedAt: 'yesterday' })).toBeNull();
    expect(parseEncounterPayload({ ...ok, extra: true })).toBeNull();
    expect(parseEncounterPayload({ ...ok, v: 2 })).toBeNull();
    expect(parseEncounterPayload({ ...ok, playedAt: '2026-12-13T10:00:00.000Z' })).toEqual({ ...ok, playedAt: '2026-12-13T10:00:00.000Z' });
  });

  it('keeps pursuit settings and rejects broken ones', () => {
    const base = { v: 1, name: 'Chase', participants: [] };
    expect(parseEncounterPayload({ ...base, pursuit: { lead: 2, strainFrom: 4, quarry: 'opponents' } })?.pursuit).toEqual({ lead: 2, strainFrom: 4, quarry: 'opponents' });
    expect(parseEncounterPayload({ ...base, pursuit: { lead: 6, strainFrom: 4, quarry: 'players' } })).toBeNull();
    expect(parseEncounterPayload({ ...base, pursuit: { lead: 2, strainFrom: 4, quarry: 'players', speed: true } })).toBeNull();
  });

  it('keeps loot, loot mode and XP', () => {
    const armed = { ...goblins, loot: [{ ref: 'srd:item:scimitar', quantity: 1 }, { ref: 'srd:item:scimitar', quantity: 1 }, { ref: 'srd:item:shortbow', quantity: 0 }], xp: 60.4 };
    const built = buildEncounterPayload({
      name: 'Docks', description: '', dmNotes: '', location: null, tags: [], slides: [],
      participants: [armed, { ...bram, xp: 5 }],
      loot: { items: [{ ref: 'srd:item:potion-of-healing', quantity: 2, condition: 'worn' }], coins: { gp: 12.2, sp: 0 } },
      lootMode: 'semi',
      pursuit: null,
      hideOpponents: false,
      hideKind: false,
      xp: 300,
    });
    expect(built).toEqual({
      v: 1, name: 'Docks',
      participants: [{ ...goblins, loot: [{ ref: 'srd:item:scimitar', quantity: 2 }], xp: 60 }, bram],
      loot: { items: [{ ref: 'srd:item:potion-of-healing', quantity: 2, condition: 'worn' }], coins: { gp: 12 } },
      lootMode: 'semi',
      xp: 300,
    });
    // An empty list means "carries nothing", unlike a missing one (the stat block's gear)
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [{ ...goblins, loot: [] }] })?.participants[0].loot).toEqual([]);
  });

  it('rejects bad loot', () => {
    const ok = { v: 1, name: 'x', participants: [goblins] };
    expect(parseEncounterPayload({ ...ok, participants: [{ ...bram, loot: [] }] })).toBeNull();
    expect(parseEncounterPayload({ ...ok, participants: [{ ...goblins, loot: [{ ref: 'scimitar', quantity: 1 }] }] })).toBeNull();
    expect(parseEncounterPayload({ ...ok, participants: [{ ...goblins, xp: -1 }] })).toBeNull();
    expect(parseEncounterPayload({ ...ok, loot: { coins: { gp: 0 } } })).toBeNull();
    expect(parseEncounterPayload({ ...ok, lootMode: 'random' })).toBeNull();
  });

  it('keeps slides; a slide without text is a comic panel', () => {
    const image = { path: `${char}/${place}.bin`, key: `${'A'.repeat(43)}=`, width: 800, height: 600 };
    const built = buildEncounterPayload({ name: 'x', description: '', dmNotes: '', location: null, tags: [], slides: [{ image, text: '  The bridge creaks.  ' }, { image, text: '   ' }], participants: [], loot: {}, lootMode: 'auto', xp: null, pursuit: null, hideOpponents: false, hideKind: false });
    expect(built?.slides).toEqual([{ image, text: 'The bridge creaks.' }, { image }]);
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [], slides: [{ image: { ...image, path: '../x' } }] })).toBeNull();
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [], slides: [] })).toBeNull();
  });

  it('counts the camps', () => {
    const allies: PreparedParticipant = { key: 'a1', source: 'party', ref: char, count: 1, side: 'allies' };
    expect(campCounts([goblins, bram, allies], () => 3)).toEqual({ friend: 4, foe: 4, neutral: 0 });
  });

  it('makes participant keys the parser accepts', () => {
    expect(parseEncounterPayload({ v: 1, name: 'x', participants: [{ ...goblins, key: participantKey() }] })).not.toBeNull();
  });
});
