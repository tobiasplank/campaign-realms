/**
 * Encounter options in module_settings (P8.3, plan 20261219_plan_ui_feedback_round.md):
 * the settings wizard writes reaction time and history, the fight writes hidden rolls,
 * and neither drops the other values.
 */
import { describe, expect, it } from 'vitest';
import { parseEncounterOptionsInput, parseEncounterSettings, withEncounterOptions, withHiddenRolls } from '../settings';

describe('parseEncounterOptionsInput', () => {
  it('accepts known values', () => {
    expect(parseEncounterOptionsInput({ reactionSeconds: 30, history: 25 })).toEqual({ reactionSeconds: 30, history: 25 });
    expect(parseEncounterOptionsInput({ reactionSeconds: 0, history: 'all' })).toEqual({ reactionSeconds: 0, history: 'all' });
  });

  it('rejects unknown keys, missing fields and values out of the lists', () => {
    expect(parseEncounterOptionsInput({ reactionSeconds: 30, history: 25, lootMode: 'auto' })).toBeNull();
    expect(parseEncounterOptionsInput({ reactionSeconds: 30 })).toBeNull();
    expect(parseEncounterOptionsInput({ reactionSeconds: 17, history: 25 })).toBeNull();
    expect(parseEncounterOptionsInput({ reactionSeconds: 30, history: '25' })).toBeNull();
    expect(parseEncounterOptionsInput([30, 25])).toBeNull();
    expect(parseEncounterOptionsInput(null)).toBeNull();
  });
});

describe('module settings writers', () => {
  const stored = { units: 'metric', journal: { authors: 'all' }, encounters: { lootMode: 'semi', reactionSeconds: 15, history: 'all', hiddenRolls: true } };

  it('keeps the former loot mode and hidden rolls when the wizard saves', () => {
    const next = withEncounterOptions(stored, { reactionSeconds: 60, history: 10 });
    expect(next.units).toBe('metric');
    expect(next.journal).toEqual({ authors: 'all' });
    expect(parseEncounterSettings(next)).toEqual({ lootMode: 'semi', reactionSeconds: 60, history: 10, hiddenRolls: true });
  });

  it('switches hidden rolls without touching the other options', () => {
    const next = withHiddenRolls(stored, false);
    expect(parseEncounterSettings(next)).toEqual({ lootMode: 'semi', reactionSeconds: 15, history: 'all', hiddenRolls: false });
    expect(next.units).toBe('metric');
  });

  it('starts from nothing', () => {
    expect(withHiddenRolls(null, true)).toEqual({ encounters: { hiddenRolls: true } });
    expect(withEncounterOptions('broken', { reactionSeconds: 10, history: 0 })).toEqual({ encounters: { reactionSeconds: 10, history: 0 } });
  });
});
