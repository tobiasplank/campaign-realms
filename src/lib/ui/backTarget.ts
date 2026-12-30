/**
 * Target of a "Back" link: the page the visitor came from, when it is one
 * of the places that lead to the current page (dashboard, a campaign, later
 * a wiki entry that mentions it). Pages in between (the editor of the same
 * character, login) don't count; the last good origin is kept per page in
 * sessionStorage, so returning from the editor still leads back to the
 * campaign. The campaign's view of an own character sends its owner on to
 * the character's page, so from there the way back is the campaign itself.
 *
 * The link names that page ("Back to Moonfall"): every page stores its name
 * on load (`rememberPageName`, called by BaseDocument), taken from its
 * document title before the first " | ". No page needs its own back label.
 *
 * Names and origins belong to the account that visited the pages: a page of
 * another account, or one seen signed out, forgets them first.
 */
import { safeRedirectPath } from '../http';

/** Path prefixes a back link may return to. Add the wiki here once it exists. */
export const BACK_ORIGINS = ['/dashboard', '/campaigns/'] as const;

const STORAGE_PREFIX = 'realm-back:';
const NAME_PREFIX = 'realm-page-name:';
/** The account names and origins belong to */
const OWNER_KEY = 'realm-back-owner';
/** Separates the page name from the rest of a document title */
const TITLE_SEPARATOR = ' | ';
const MAX_NAME_LENGTH = 80;

/** The page name part of a document title, null when empty */
export function pageNameFromTitle(title: string): string | null {
  const name = title.split(TITLE_SEPARATOR)[0].trim().slice(0, MAX_NAME_LENGTH);
  return name || null;
}

/** The tab's storage for names and origins, without those of another account; throws where it is blocked */
function ownStorage(): Storage {
  const storage = window.sessionStorage;
  const account = document.documentElement.dataset.account ?? null;
  if (storage.getItem(OWNER_KEY) !== account) {
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) if (key?.startsWith(STORAGE_PREFIX) || key?.startsWith(NAME_PREFIX)) storage.removeItem(key);
    if (account) storage.setItem(OWNER_KEY, account);
    else storage.removeItem(OWNER_KEY);
  }
  return storage;
}

/** Names are kept by the language they were read in: after a switch the old one would stand in the new text */
const nameKey = (path: string): string => `${NAME_PREFIX}${document.documentElement.lang}:${path}`;

/** Stores the name of the current page for back links on later pages */
export function rememberPageName(): void {
  const name = pageNameFromTitle(document.title);
  if (!name) return;
  try {
    ownStorage().setItem(nameKey(window.location.pathname), name);
  } catch {
    // sessionStorage can be blocked (privacy settings)
  }
}

function storedPageName(path: string): string | null {
  try {
    return ownStorage().getItem(nameKey(pathOf(path)));
  } catch {
    return null;
  }
}

/**
 * The same-origin path of `referrer` when it is an allowed origin and not
 * the current page or one below it; otherwise null.
 */
export function backPathFromReferrer(referrer: string, origin: string, currentPath: string): string | null {
  if (!referrer) return null;
  let url: URL;
  try {
    url = new URL(referrer);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  const path = safeRedirectPath(`${url.pathname}${url.search}${url.hash}`, '');
  if (!path) return null;
  const current = currentPath.replace(/\/+$/, '');
  if (url.pathname === current || url.pathname.startsWith(`${current}/`)) return null;
  const allowed = BACK_ORIGINS.some((prefix) => (prefix.endsWith('/') ? url.pathname.startsWith(prefix) : url.pathname === prefix || url.pathname.startsWith(`${prefix}/`)));
  return allowed ? path : null;
}

const OWN_CHARACTER = /^\/characters\/([^/]+)$/;
const CAMPAIGN_CHARACTER = /^(\/campaigns\/[^/]+)\/characters\/([^/?#]+)(?:[/?#]|$)/;

/** `path`, or its campaign when it is the campaign's view of the very character shown at `currentPath`: that view only leads here again */
export function withoutOwnView(path: string, currentPath: string): string {
  const own = OWN_CHARACTER.exec(currentPath.replace(/\/+$/, ''));
  const view = CAMPAIGN_CHARACTER.exec(path);
  return own && view && own[1] === view[2] ? view[1] : path;
}

const pathOf = (path: string): string => new URL(path, window.location.origin).pathname;

/**
 * Whether the back links from the page the visitor just left lead here, over
 * however many pages: they came back, so this page keeps the origin it had.
 * Otherwise these pages would send the visitor round in a circle.
 */
function leadsBackHere(storage: Storage, referrer: string, currentPath: string): boolean {
  const passed = new Set<string>();
  for (let path = pathOf(referrer); !passed.has(path); ) {
    passed.add(path);
    const target = storage.getItem(`${STORAGE_PREFIX}${path}`);
    if (target === null) return false;
    path = pathOf(target);
    if (path === currentPath || withoutOwnView(path, currentPath) !== path) return true;
  }
  return false;
}

export interface BackTarget {
  href: string;
  /** Name of the target page, null when unknown */
  name: string | null;
}

/** Resolves the back target in the browser and remembers it for this page */
export function resolveBackTarget(fallback: string): BackTarget {
  if (typeof window === 'undefined') return { href: fallback, name: null };
  const { pathname } = window.location;
  const key = `${STORAGE_PREFIX}${pathname}`;
  const origin = backPathFromReferrer(document.referrer, window.location.origin, pathname);
  const fromReferrer = origin && withoutOwnView(origin, pathname);
  let href = fromReferrer ?? fallback;
  try {
    const storage = ownStorage();
    if (fromReferrer && !leadsBackHere(storage, fromReferrer, pathname)) storage.setItem(key, fromReferrer);
    else {
      const stored = storage.getItem(key);
      href = stored ? withoutOwnView(safeRedirectPath(stored, fallback), pathname) : fallback;
    }
  } catch {
    // sessionStorage can be blocked (privacy settings)
  }
  return { href, name: storedPageName(href) };
}
