/**
 * Pictures of maps on the table that nobody deleted (plan 07b): a picture is
 * drawn for one moment, and a page that closes between storing the file and
 * showing it leaves the file behind. This browser remembers path and time of
 * every one it stores, nothing else, and deletes what lies nowhere at the
 * next visit.
 */
import { deleteWikiImage } from '../wiki/images';
import { isInt, isText, objectWith } from '../validate';

const KEY = 'realm:table-map-files';
/** Another tab may still be about to show it */
const SURELY_LEFT_MS = 10 * 60 * 1000;
const MOST = 50;

interface StoredFile {
  campaign: string;
  path: string;
  at: number;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function parseFile(value: unknown): StoredFile | null {
  const raw = objectWith(value, ['campaign', 'path', 'at']);
  return raw && isText(raw.campaign, 64) && isText(raw.path, 100) && isInt(raw.at, 0, Number.MAX_SAFE_INTEGER) ? { campaign: raw.campaign, path: raw.path, at: raw.at } : null;
}

function read(store: Store): StoredFile[] {
  try {
    const value: unknown = JSON.parse(store.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? value.map(parseFile).filter((file): file is StoredFile => file !== null) : [];
  } catch {
    return [];
  }
}

function write(store: Store, files: readonly StoredFile[]): void {
  try {
    if (files.length === 0) store.removeItem(KEY);
    else store.setItem(KEY, JSON.stringify(files.slice(-MOST)));
  } catch {
    // Without storage the file stays until the campaign goes; showing works all the same
  }
}

export const rememberFile = (campaign: string, path: string, store: Store = window.localStorage, now = Date.now()): void => write(store, [...read(store), { campaign, path, at: now }]);
export const forgetFile = (path: string, store: Store = window.localStorage): void => {
  const files = read(store);
  if (files.some((file) => file.path === path)) write(store, files.filter((file) => file.path !== path));
};

/** Files of this campaign that surely lie nowhere: not on the table, and not just stored */
export const leftFiles = (campaign: string, shown: string | null, store: Store = window.localStorage, now = Date.now()): string[] =>
  read(store).filter((file) => file.campaign === campaign && file.path !== shown && now - file.at > SURELY_LEFT_MS).map(({ path }) => path);

/** Files an earlier visit left behind; `shown` is the picture that lies on the table */
export async function dropLeftFiles(campaignId: string, shown: string | null): Promise<void> {
  for (const path of leftFiles(campaignId, shown)) {
    await deleteWikiImage(path);
    forgetFile(path);
  }
}
