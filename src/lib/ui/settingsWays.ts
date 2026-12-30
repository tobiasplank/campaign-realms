/**
 * Where a step of the settings leads when it is done: back to "Secure your
 * account" when it was opened from there (`?secure`), otherwise to its area.
 */
export const SECURE_PATH = '/settings/secure';

export const fromSecure = (path: string): string => `${path}${path.includes('?') ? '&' : '?'}secure`;
export const wayBack = (search: URLSearchParams, area: string): string => (search.has('secure') ? SECURE_PATH : area);
/** The address of this page with its search, for the way over the code page and back */
export const thisAddress = (): string => window.location.pathname + window.location.search;
