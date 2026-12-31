import { describe, expect, it } from 'vitest';
import { extendedTravelDc, paceIn, paceMilesPerHour, specialMilesPerHour, TERRAIN_RULES, TERRAINS, vesselMilesPerHour, VESSELS } from '../travel';

describe('Travel Pace (SRD 5.2.1)', () => {
  it('counts an hour as an eighth of the day', () => {
    expect((['slow', 'normal', 'fast'] as const).map((pace) => paceMilesPerHour(pace) * 8)).toEqual([18, 24, 30]);
  });
  it('keeps the terrain\'s limit, which a good road raises by one step', () => {
    const fast = (road: boolean) => Object.fromEntries(TERRAINS.map((terrain) => [terrain, paceIn(terrain, road, { pace: 'fast', coldGear: true })]));
    expect(fast(false)).toEqual({ arctic: 'fast', coastal: 'normal', desert: 'normal', forest: 'normal', grassland: 'fast', hill: 'normal', mountain: 'slow', swamp: 'slow', underdark: 'normal', urban: 'normal' });
    expect(fast(true)).toMatchObject({ grassland: 'fast', forest: 'fast', mountain: 'normal', swamp: 'normal' });
    // A road never makes a group hurry
    expect(paceIn('grassland', true, { pace: 'slow' })).toBe('slow');
  });
  it('is slow with a slowed traveller, and not fast in the cold without gear', () => {
    expect(paceIn('grassland', true, { pace: 'fast', slowed: true })).toBe('slow');
    expect(paceIn('arctic', false, { pace: 'fast' })).toBe('normal');
  });
  it('knows the DCs of the terrain', () => {
    expect(TERRAINS.map((terrain) => TERRAIN_RULES[terrain].foragingDc)).toEqual([20, 10, 20, 10, 15, 15, 20, 10, 20, 20]);
    expect(TERRAINS.map((terrain) => TERRAIN_RULES[terrain].navigationDc)).toEqual([10, 5, 10, 15, 5, 10, 15, 15, 10, 15]);
    expect(TERRAINS.map((terrain) => TERRAIN_RULES[terrain].searchDc)).toEqual([10, 15, 10, 15, 15, 15, 20, 20, 20, 15]);
  });
  it('turns a special Speed into miles', () => {
    expect(specialMilesPerHour(60, 'normal')).toBe(6);
    expect(specialMilesPerHour(90, 'fast') * 8).toBe(96);
    // 24 x 2/3 and 28 x 4/3, rounded down for the day
    expect(specialMilesPerHour(30, 'slow') * 8).toBe(16);
    expect(specialMilesPerHour(35, 'fast') * 8).toBe(37);
  });
  it('asks for saves from the ninth hour on', () => {
    expect([8, 9, 10, 12].map(extendedTravelDc)).toEqual([null, 11, 12, 14]);
  });
});

describe('Airborne and Waterborne Vehicles (SRD 5.2.1)', () => {
  it('has the speeds of the table', () => {
    expect(VESSELS.map((vessel) => vesselMilesPerHour(vessel))).toEqual([1.5, 1, 2, 2.5, 3, 4, 8]);
  });
  it('halves ships against the wind and adds the current', () => {
    expect(vesselMilesPerHour('sailing_ship', { headwind: true })).toBe(1);
    expect(vesselMilesPerHour('rowboat', { current: 3 })).toBe(4.5);
    expect(vesselMilesPerHour('keelboat', { current: -1 })).toBeNull();
    expect(vesselMilesPerHour('galley', { current: -3 })).toBe(1);
    expect(vesselMilesPerHour('longship', { current: -3 })).toBeNull();
  });
});
