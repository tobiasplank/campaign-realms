import { describe, expect, it } from 'vitest';
import { ownBuild, parseBuildSignal, parseChangeSignal } from '../signal';

const CAMPAIGN = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';

describe('parseChangeSignal', () => {
  it('accepts signals from the trigger (extra id from realtime.send included)', () => {
    expect(parseChangeSignal({ id: 'x', table: 'characters', op: 'UPDATE', campaign: CAMPAIGN })).toEqual({ table: 'characters', op: 'UPDATE', campaign: CAMPAIGN });
    expect(parseChangeSignal({ table: 'campaign_members', op: 'DELETE', campaign: null })).toEqual({ table: 'campaign_members', op: 'DELETE', campaign: null });
  });

  it('rejects unknown tables, operations and malformed campaigns', () => {
    expect(parseChangeSignal({ table: 'profiles', op: 'UPDATE', campaign: CAMPAIGN })).toBeNull();
    expect(parseChangeSignal({ table: 'characters', op: 'TRUNCATE', campaign: CAMPAIGN })).toBeNull();
    expect(parseChangeSignal({ table: 'characters', op: 'UPDATE', campaign: 'y73hj5bsbn' })).toBeNull();
    expect(parseChangeSignal(null)).toBeNull();
    expect(parseChangeSignal('characters')).toBeNull();
  });
});

describe('parseBuildSignal (S0b)', () => {
  it('accepts the build ids the config makes', () => {
    expect(parseBuildSignal({ id: '9cd2c34a1b2c' })).toBe('9cd2c34a1b2c');
    expect(parseBuildSignal({ id: 'mj8x2k1q' })).toBe('mj8x2k1q');
  });

  it('rejects other shapes, extra keys and odd ids', () => {
    expect(parseBuildSignal({ id: '' })).toBeNull();
    expect(parseBuildSignal({ id: 'ABC' })).toBeNull();
    expect(parseBuildSignal({ id: 'a'.repeat(41) })).toBeNull();
    expect(parseBuildSignal({ id: 'abc', extra: 1 })).toBeNull();
    expect(parseBuildSignal({ id: 42 })).toBeNull();
    expect(parseBuildSignal('abc')).toBeNull();
    expect(parseBuildSignal(null)).toBeNull();
  });

  it('reads its own build without Vite\'s define in tests', () => {
    expect(ownBuild()).toBe('test');
  });
});
