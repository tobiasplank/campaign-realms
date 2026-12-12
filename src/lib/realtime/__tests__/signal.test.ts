import { describe, expect, it } from 'vitest';
import { parseChangeSignal } from '../signal';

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
