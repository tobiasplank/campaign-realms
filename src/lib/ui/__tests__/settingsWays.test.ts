/** Ways between the pages of the settings */
import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';
import { SETTINGS_AREAS } from '../settingsAreas';
import { fromSecure, namedSteps, SECURE_PATH, wayBack } from '../settingsWays';

it('leads back to "Secure your account" only from there', () => {
  expect(fromSecure('/settings/password', [])).toBe('/settings/password?secure=');
  expect(fromSecure('/settings/vault?next=words', ['password', 'everywhere'])).toBe('/settings/vault?next=words&secure=everywhere.password');
  expect(wayBack(new URLSearchParams('next=words&secure='), '/settings/vault')).toBe(SECURE_PATH);
  expect(wayBack(new URLSearchParams('secure=everywhere'), '/settings/sign-in')).toBe(`${SECURE_PATH}?done=everywhere`);
  expect(wayBack(new URLSearchParams('secure=everywhere'), '/settings/sign-in', 'password')).toBe(`${SECURE_PATH}?done=everywhere.password`);
  expect(wayBack(new URLSearchParams('next=words'), '/settings/vault')).toBe('/settings/vault');
});

it('reads only steps it knows', () => {
  expect(namedSteps('words.other.everywhere.words')).toEqual(['everywhere', 'words']);
  expect(namedSteps(null)).toEqual([]);
});

it('names pages that exist', () => {
  for (const path of [SECURE_PATH, ...SETTINGS_AREAS.map(({ href }) => href)]) expect([path, existsSync(new URL(`../../../pages${path}.astro`, import.meta.url))]).toEqual([path, true]);
});
