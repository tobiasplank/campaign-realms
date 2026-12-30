import { describe, expect, it } from 'vitest';
import { buildLaunch, type LaunchContext } from '../launch';
import type { PreparedParticipant } from '../prepared';
import { characterSeat, participantSeat, seatSides, surpriseSeats, withSeats } from '../surprise';

const BRAM = '0190aaaa-0000-7000-8000-000000000001';
const TAMSIN = '0190aaaa-0000-7000-8000-000000000002';
const GONE = '0190aaaa-0000-7000-8000-000000000003';
const NAMES = new Map([['srd:goblin', 'Goblin'], ['srd:ogre', 'Ogre'], [`pc:${BRAM}`, 'Bram'], [`pc:${TAMSIN}`, 'Tamsin']]);
const MEMBERS = new Map([['party', [BRAM, TAMSIN, GONE]]]);

const participants: PreparedParticipant[] = [
  { key: 'a', source: 'srd', ref: 'goblin', count: 3, side: 'enemies' },
  { key: 'b', source: 'pc', ref: BRAM, count: 1, side: 'players' },
  { key: 'c', source: 'party', ref: 'party', count: 1, side: 'players' },
  { key: 'd', source: 'srd', ref: 'ogre', count: 1, side: 'neutral', label: 'Grum' },
];
const seats = surpriseSeats(participants, {
  nameOf: (item) => item.label ?? NAMES.get(`${item.source}:${item.ref}`) ?? 'Unknown',
  membersOf: (id) => MEMBERS.get(id) ?? [],
  characterName: (id) => NAMES.get(`pc:${id}`) ?? null,
});
const ctx = (surprised: ReadonlySet<string>): LaunchContext => ({
  names: NAMES,
  creatureStats: new Map(),
  partyMembers: MEMBERS,
  characters: new Set([BRAM, TAMSIN]),
  surprised,
  unknownName: 'Unknown',
  srdStats: async () => ({ ac: 12, hpMax: 7, initMod: 2 }),
});

describe('surprise', () => {
  it('offers exactly the combatants the start brings in, with their names and sides', async () => {
    const launch = await buildLaunch(participants, ctx(new Set()));
    expect(seats.map(({ name, side }) => ({ name, side }))).toEqual(launch.combatants.map(({ name, side }) => ({ name, side })));
    expect(launch.combatants.some((item) => item.surprised)).toBe(false);
  });

  it('surprises single combatants, who alone roll with Disadvantage', async () => {
    const launch = await buildLaunch(participants, ctx(new Set([participantSeat('a', 2), characterSeat(TAMSIN)])));
    expect(launch.combatants.filter((item) => item.surprised).map((item) => item.name)).toEqual(['Goblin 2', 'Tamsin']);
    const twoDice = launch.initiatives.filter((roll) => roll.dice.length === 2).map((roll) => launch.combatants.find((item) => item.pid === roll.pid)?.name);
    expect(twoDice).toEqual(['Goblin 2']);
  });

  it('switches whole sides and says when all of a side are chosen', () => {
    const enemies = seats.filter((seat) => seat.side === 'enemies').map((seat) => seat.id);
    const all = withSeats(new Set([characterSeat(BRAM)]), enemies, true);
    expect(seatSides(seats, all).map(({ side, all: whole }) => [side, whole])).toEqual([['players', false], ['enemies', true], ['neutral', false]]);
    const fewer = withSeats(all, [enemies[0]!], false);
    expect(seatSides(seats, fewer).find((item) => item.side === 'enemies')?.all).toBe(false);
    expect(fewer.has(characterSeat(BRAM))).toBe(true);
  });
});
