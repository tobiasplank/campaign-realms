/**
 * Pages that could not read what decides whether they may be shown (the
 * campaign, the member's role). They say so instead of sending the member
 * away as if the campaign were gone.
 */
import type { AstroGlobal } from 'astro';
import { logApiError } from './errors';

/** Shows /unavailable in place of the page; the address stays, so loading again is enough */
export function unreadPage(Astro: Pick<AstroGlobal, 'rewrite'>, error: unknown): Promise<Response> {
  logApiError('pages', 'Loading a page failed', error);
  return Astro.rewrite('/unavailable');
}
