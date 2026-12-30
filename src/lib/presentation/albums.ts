/**
 * Albums of the DM's pictures (plan 20261229_plan_picture_albums.md): one
 * level, one row per campaign that only DM roles read. A picture is in one
 * album or in none; its own row knows nothing of it. Pure functions; store.ts
 * saves what they return, always from the newest state.
 */
import { hasOnly, isObject, isText, isUuid } from '../validate';
import type { ScenePicturePayload } from './piece';

export const ALBUM_LIMITS = { albums: 100, name: 80, items: 2000 } as const;

export interface Album {
  id: string;
  name: string;
  /** Rows of pictures in their order; one that is gone is skipped */
  items: string[];
}

/** Content kind `picture_albums`, visibility `gm` */
export interface AlbumsPayload {
  v: 1;
  albums: Album[];
}

export const NO_ALBUMS: AlbumsPayload = { v: 1, albums: [] };

function parseAlbum(value: unknown): Album | null {
  if (!isObject(value) || !hasOnly(value, ['id', 'name', 'items'])) return null;
  const { id, name, items } = value;
  if (!isUuid(id) || !isText(name, ALBUM_LIMITS.name) || !name.trim() || !Array.isArray(items) || !items.every(isUuid)) return null;
  return { id, name, items: [...items] };
}

export function parseAlbums(value: Record<string, unknown>): AlbumsPayload | null {
  if (!hasOnly(value, ['v', 'albums']) || !Array.isArray(value.albums) || value.albums.length > ALBUM_LIMITS.albums) return null;
  const albums = value.albums.map(parseAlbum);
  if (!albums.every((album): album is Album => album !== null)) return null;
  const items = albums.flatMap((album) => album.items);
  if (items.length > ALBUM_LIMITS.items || new Set(items).size !== items.length || new Set(albums.map(({ id }) => id)).size !== albums.length) return null;
  return { v: 1, albums };
}

const change = (payload: AlbumsPayload, id: string, how: (album: Album) => Album): AlbumsPayload => ({ v: 1, albums: payload.albums.map((album) => (album.id === id ? how(album) : album)) });

/** Without pictures that were deleted */
export function withoutPictures(payload: AlbumsPayload, ids: readonly string[]): AlbumsPayload {
  const gone = new Set(ids);
  if (!payload.albums.some(({ items }) => items.some((id) => gone.has(id)))) return payload;
  return { v: 1, albums: payload.albums.map((album) => ({ ...album, items: album.items.filter((id) => !gone.has(id)) })) };
}

export const countPictures = ({ albums }: AlbumsPayload): number => albums.reduce((sum, { items }) => sum + items.length, 0);

/**
 * Puts pictures at the end of an album, or into none (`albumId` null). An
 * album that is gone or has no room changes nothing: `albumOf` tells.
 */
export function movedTo(payload: AlbumsPayload, ids: readonly string[], albumId: string | null): AlbumsPayload {
  if (albumId === null) return withoutPictures(payload, ids);
  const album = payload.albums.find(({ id }) => id === albumId);
  const moving = [...new Set(ids)].filter((id) => !album?.items.includes(id));
  if (!album || moving.length === 0) return payload;
  const rest = withoutPictures(payload, moving);
  if (countPictures(rest) + moving.length > ALBUM_LIMITS.items) return payload;
  return change(rest, albumId, (target) => ({ ...target, items: [...target.items, ...moving] }));
}

export const withAlbum = (payload: AlbumsPayload, id: string, name: string): AlbumsPayload =>
  payload.albums.length >= ALBUM_LIMITS.albums || payload.albums.some((album) => album.id === id) ? payload : { v: 1, albums: [...payload.albums, { id, name, items: [] }] };

export const renamed = (payload: AlbumsPayload, id: string, name: string): AlbumsPayload =>
  payload.albums.some((album) => album.id === id && album.name !== name) ? change(payload, id, (album) => ({ ...album, name })) : payload;

/** Its pictures stay, without an album */
export const withoutAlbum = (payload: AlbumsPayload, id: string): AlbumsPayload =>
  payload.albums.some((album) => album.id === id) ? { v: 1, albums: payload.albums.filter((album) => album.id !== id) } : payload;

export const albumOf = ({ albums }: AlbumsPayload, pictureId: string): Album | undefined => albums.find(({ items }) => items.includes(pictureId));

interface Named {
  id: string;
  payload: ScenePicturePayload;
}

/** What DM roles call a picture: its name, else the line players read */
export const titleOf = ({ name, line }: Pick<ScenePicturePayload, 'name' | 'line'>): string | undefined => name ?? line;

export interface Sorted<T> {
  albums: { album: Album; pictures: T[] }[];
  /** Pictures without an album */
  loose: T[];
}

/** Every picture in its place; ids of pictures that are gone are skipped */
export function sorted<T extends Named>({ albums }: AlbumsPayload, pictures: readonly T[]): Sorted<T> {
  const byId = new Map(pictures.map((picture) => [picture.id, picture]));
  const placed = albums.map((album) => ({ album, pictures: album.items.map((id) => byId.get(id)).filter((picture): picture is T => picture !== undefined) }));
  const inAlbums = new Set(albums.flatMap(({ items }) => items));
  return { albums: placed, loose: pictures.filter(({ id }) => !inAlbums.has(id)) };
}

/**
 * What stands before and after a picture of an album, for leafing through it.
 * `at` is the picture shown now, or the last one of the album that was; the
 * first comes next when there is none.
 */
export function beside(ids: readonly string[], at: string | null): { previous: string | null; next: string | null } {
  const index = at === null ? -1 : ids.indexOf(at);
  return { previous: ids[index - 1] ?? null, next: ids[index + 1] ?? null };
}

/** Albums by their name; pictures by name, line and note. Every word has to be there. */
export function searched<T extends Named>({ albums, loose }: Sorted<T>, query: string): { albums: Sorted<T>['albums']; pictures: T[] } {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const has = (...texts: (string | undefined)[]) => {
    const text = texts.join('\n').toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  };
  return {
    albums: albums.filter(({ album }) => has(album.name)),
    pictures: [...albums.flatMap(({ pictures }) => pictures), ...loose].filter(({ payload }) => has(payload.name, payload.line, payload.note)),
  };
}
