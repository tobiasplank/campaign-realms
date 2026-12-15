// The campaign's unit system in module_settings (plan 20261215_plan_campaign_units.md)
import { describe, expect, it } from 'vitest';
import { campaignUnitSystem, parseUnitChoice, withUnitChoice } from '../units';

describe('campaign units', () => {
  it('reads the stored system and nothing else', () => {
    expect(campaignUnitSystem({ units: 'metric', encounters: { lootMode: 'auto' } })).toBe('metric');
    expect(campaignUnitSystem({ units: 'imperial' })).toBe('imperial');
    expect(campaignUnitSystem({ units: 'language' })).toBeUndefined();
    expect(campaignUnitSystem({})).toBeUndefined();
    expect(campaignUnitSystem(null)).toBeUndefined();
  });

  it('accepts only the offered choices', () => {
    expect(parseUnitChoice('language')).toBe('language');
    expect(parseUnitChoice('metric')).toBe('metric');
    expect(parseUnitChoice('si')).toBeUndefined();
    expect(parseUnitChoice(1)).toBeUndefined();
  });

  it('keeps the other module options when the choice changes', () => {
    const settings = { encounters: { lootMode: 'auto' }, units: 'imperial' };
    expect(withUnitChoice(settings, 'metric')).toEqual({ encounters: { lootMode: 'auto' }, units: 'metric' });
    expect(withUnitChoice(settings, 'language')).toEqual({ encounters: { lootMode: 'auto' } });
    expect(withUnitChoice(null, 'imperial')).toEqual({ units: 'imperial' });
  });
});
