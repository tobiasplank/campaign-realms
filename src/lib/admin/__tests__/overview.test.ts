import { describe, expect, it } from 'vitest';
import { changedSettings, closedBy, type SettingSwitches } from '../settings';
import { campaignNumbers } from '../overview';

describe('numbers of all campaigns', () => {
  it('counts states and the modules in use, most used first', () => {
    const numbers = campaignNumbers([
      { is_suspended: false, is_archived: false, modules: { shops: true, quests: true } },
      { is_suspended: true, is_archived: false, modules: { shops: false, quests: true } },
      { is_suspended: false, is_archived: true, modules: { shops: false, quests: true } },
    ]);
    expect(numbers).toMatchObject({ total: 3, active: 1, suspended: 1, archived: 1 });
    const counts = numbers.modules.map((module) => module.count);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(numbers.modules.find((module) => module.id === 'quests')?.count).toBe(3);
    expect(numbers.modules.find((module) => module.id === 'shops')?.count).toBe(1);
  });

  it('is empty without campaigns', () => {
    expect(campaignNumbers([])).toMatchObject({ total: 0, active: 0 });
  });
});

describe('settings that shut members out', () => {
  const open: SettingSwitches = { maintenance_mode: false, registration_open: true, auth_enabled: true, password_auth_allowed: true, mfa_enforced_globally: false };

  it('names maintenance and closed ways to sign in, only when they change', () => {
    expect(closedBy(open, { ...open, maintenance_mode: true, auth_enabled: false, password_auth_allowed: false })).toEqual(['maintenance_mode', 'auth_enabled', 'password_auth_allowed']);
    expect(closedBy({ ...open, maintenance_mode: true }, { ...open, maintenance_mode: true })).toEqual([]);
  });

  it('asks nothing for opening again, registration and the second factor', () => {
    expect(closedBy({ ...open, maintenance_mode: true, auth_enabled: false }, open)).toEqual([]);
    expect(closedBy(open, { ...open, registration_open: false, mfa_enforced_globally: true })).toEqual([]);
  });
});

describe('what a write of the settings leaves in the log', () => {
  const before = { maintenance_mode: false, registration_open: true, auth_enabled: true, password_auth_allowed: true, mfa_enforced_globally: false, maintenance_message: null };

  it('names only what changed, with its value of before', () => {
    expect(changedSettings(before, { ...before, registration_open: false, maintenance_message: 'Back at noon' })).toEqual({
      changes: { registration_open: false, maintenance_message: 'Back at noon' },
      previous: { registration_open: true, maintenance_message: null },
    });
  });

  it('is nothing when a write changed nothing', () => {
    expect(changedSettings(before, { ...before })).toBeNull();
  });

  it('counts every value when the settings of before could not be read', () => {
    expect(Object.keys(changedSettings(null, before)?.changes ?? {})).toHaveLength(6);
  });
});
