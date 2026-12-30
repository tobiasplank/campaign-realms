/**
 * Which album this page of the tab's history has open (plan
 * 20261229_plan_picture_albums.md). Never in the address: its id comes from
 * what only DM roles read ([SEC-1]).
 */
import { storeHandoff, takeHandoff } from '../../lib/ui/handoff';
import { isObject, isUuid } from '../../lib/validate';

const UUID_LENGTH = 36;
const tableTarget = (campaignId: string) => `table-album:${campaignId}`;

/** Pictures without an album stand on a shelf of their own */
export const LOOSE = 'loose';

export const openedAlbum = (): string | null => {
  const state: unknown = window.history.state;
  return isObject(state) && (state.pictureAlbum === LOOSE || isUuid(state.pictureAlbum)) ? state.pictureAlbum : null;
};

/** `push`: the way back leads to what was open before */
export function keepOpened(id: string | null, how: 'push' | 'replace'): void {
  const state: unknown = window.history.state;
  const next = { ...(isObject(state) ? state : {}), pictureAlbum: id };
  if (how === 'push') window.history.pushState(next, '');
  else window.history.replaceState(next, '');
}

/** To the table, with this album beside it */
export function showAlbumOnTable(campaignId: string, albumId: string, tableHref: string): void {
  storeHandoff(tableTarget(campaignId), albumId, UUID_LENGTH);
  window.location.assign(tableHref);
}

/** The album beside the table; still there when the page loads again */
export function albumBesideTable(campaignId: string): string | null {
  const handed = takeHandoff(tableTarget(campaignId), UUID_LENGTH);
  if (isUuid(handed)) keepOpened(handed, 'replace');
  return openedAlbum();
}
