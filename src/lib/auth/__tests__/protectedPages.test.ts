/** Every page of the application either needs an account or is open on purpose. */
import { readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { isProtected } from '../protectedPages';

/** Pages for visitors without an account; `/login/mfa` is checked by the middleware itself */
const OPEN = ['/', '/404', '/dev/styleguide', '/imprint', '/login', '/login/address-changed', '/login/forgot', '/login/mfa', '/maintenance', '/privacy', '/register', '/register/check-email', '/unavailable'];

const pages = readdirSync(new URL('../../../pages', import.meta.url), { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.astro'))
  .map((file) => `/${file.replaceAll('\\', '/').replace(/\.astro$/, '').replace(/(?:^|\/)index$/, '')}`);

it('names the open pages, all others need an account', () => {
  expect(pages.filter((page) => !isProtected(page)).sort()).toEqual(OPEN);
});
