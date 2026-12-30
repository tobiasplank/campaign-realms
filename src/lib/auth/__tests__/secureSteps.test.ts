/** Which steps of "Secure your account" count as done */
import { expect, it } from 'vitest';
import type { AccountEvent, AccountEventKind } from '../accountEvents';
import { stepsDone } from '../secureSteps';

const NOW = Date.parse('2026-12-30T20:00:00Z');
const HERE = { browser: 'Firefox', system: 'Linux', country: 'DE' };
const event = (kind: AccountEventKind, minutesAgo: number, device = HERE): AccountEvent => ({ kind, at: new Date(NOW - minutesAgo * 60_000).toISOString(), ...device });

it('counts only steps the way through the page names', () => {
  const events = [event('passwordChanged', 1), event('signedOutEverywhere', 5)];
  expect(stepsDone([], events, HERE, NOW)).toEqual([]);
  expect(stepsDone(['everywhere', 'password'], events, HERE, NOW)).toEqual(['everywhere', 'password']);
});

it('leaves a step open that the history does not confirm', () => {
  expect(stepsDone(['words'], [event('passwordChanged', 1)], HERE, NOW)).toEqual([]);
  expect(stepsDone(['words'], [event('seedRenewed', 25 * 60)], HERE, NOW)).toEqual([]);
});

it('opens a step again when the app was taken off or something changed elsewhere since', () => {
  expect(stepsDone(['app'], [event('appOn', 1), event('appOff', 2)], HERE, NOW)).toEqual(['app']);
  expect(stepsDone(['app'], [event('appOff', 1), event('appOn', 2)], HERE, NOW)).toEqual([]);
  const elsewhere = { ...HERE, system: 'Windows' };
  expect(stepsDone(['password'], [event('passwordChanged', 1, elsewhere), event('passwordChanged', 2)], HERE, NOW)).toEqual([]);
});
