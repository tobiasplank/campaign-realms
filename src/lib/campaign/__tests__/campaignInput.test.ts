/* Request body parsers of the campaign create and settings routes (audit fix plan WP-11) */
import { describe, expect, it } from 'vitest';
import { DEFAULT_CAMPAIGN_MODULES, parseModulesInput } from '../modules';
import { parseCampaignLanguages } from '../wizard';

describe('parseCampaignLanguages', () => {
  it('accepts offered codes, trimmed and lowercased', () => {
    expect(parseCampaignLanguages(['de', ' EN '])).toEqual(['de', 'en']);
  });

  it('rejects empty, unknown, repeated and non-text entries', () => {
    expect(parseCampaignLanguages([])).toBeNull();
    expect(parseCampaignLanguages('de')).toBeNull();
    expect(parseCampaignLanguages(['xx'])).toBeNull();
    expect(parseCampaignLanguages(['de', 'de'])).toBeNull();
    expect(parseCampaignLanguages(['de', 1])).toBeNull();
    expect(parseCampaignLanguages(Array.from({ length: 6 }, () => 'de'))).toBeNull();
  });
});

describe('parseModulesInput', () => {
  it('applies boolean switches on the base', () => {
    expect(parseModulesInput({ shops: false }, DEFAULT_CAMPAIGN_MODULES)).toEqual({ ...DEFAULT_CAMPAIGN_MODULES, shops: false });
    expect(parseModulesInput({}, DEFAULT_CAMPAIGN_MODULES)).toEqual(DEFAULT_CAMPAIGN_MODULES);
  });

  it('rejects unknown modules, non-boolean values and non-objects', () => {
    expect(parseModulesInput({ arena: true }, DEFAULT_CAMPAIGN_MODULES)).toBeNull();
    expect(parseModulesInput({ shops: 'off' }, DEFAULT_CAMPAIGN_MODULES)).toBeNull();
    expect(parseModulesInput(null, DEFAULT_CAMPAIGN_MODULES)).toBeNull();
    expect(parseModulesInput([true], DEFAULT_CAMPAIGN_MODULES)).toBeNull();
  });
});
