/**
 * Browser runtime for the local MCP server (plan
 * 20261215_plan_claude_mcp_server.md, phase M1): the domain stores in
 * src/lib call relative `/api/...` paths with the page's cookies and keep
 * small markers in localStorage. In Node, `installRuntime` gives them the
 * same ground: a fetch that resolves paths against the campaign server,
 * sends and keeps the session cookies (in memory only) and the Origin
 * header, plus storages that live in memory. Nothing of it is written to disk.
 * Writes outside the assistant's own (`ASSISTANT_WRITES`, decision D6) never
 * leave the device.
 */
import { refuseUnconfirmed } from '../../src/lib/campaignContent/client';
import { hasOnly, isObject } from '../../src/lib/validate';
import { CLIENT_HEADER, OUTDATED_CODE, OUTDATED_STATUS } from '../../src/lib/versions/client';
import { ownVersion } from '../../src/lib/versions/current';
import { CancelledError, isCancelled } from './cancel';

/** The systems as devices.ts knows them */
const SYSTEM_NAMES: Partial<Record<NodeJS.Platform, string>> = { win32: 'Windows', darwin: 'Macintosh', linux: 'Linux' };

/** Cookie jar of one session: name to value, in memory only */
export class CookieJar {
  private readonly cookies = new Map<string, string>();

  /** Takes the Set-Cookie headers of an answer; empty values and past expiry delete */
  take(headers: Headers): void {
    for (const line of headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(';');
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attributes.some((attribute) => {
        const [key, raw] = attribute.split('=').map((part) => part.trim());
        if (key.toLowerCase() === 'max-age') return Number(raw) <= 0;
        if (key.toLowerCase() === 'expires') return Date.parse(raw) <= Date.now();
        return false;
      });
      if (!value || expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  header(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  clear(): void {
    this.cookies.clear();
  }

  get size(): number {
    return this.cookies.size;
  }
}

/** Storage with the Web Storage interface, kept in memory */
export class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  clear(): void {
    this.items.clear();
  }
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
  setItem(key: string, value: string): void {
    this.items.set(key, String(value));
  }
}

/** Resolves a request target against the campaign server; other origins are refused */
export function resolveTarget(input: string | URL | Request, base: URL): URL {
  const raw = input instanceof Request ? input.url : input.toString();
  const url = new URL(raw, base);
  if (url.origin !== base.origin) throw new Error('Refusing a request to another origin');
  return url;
}

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * The only writes the assistant may send (decision D6): signing in, campaign
 * content of the assistant's kinds, private journal entries, the planning live channel, a new
 * character draft and its sections, and what DM roles write for a character
 * (`character_update`): a proposal its player confirms, an inventory entry,
 * a change of the play state, the XP ledger with its notice, taking back a
 * proposal of its own nobody answered, goods of a shop, sessions played in the
 * past, and new NPCs with their first stat block. Everything else stays an action of the
 * member in the app: releasing quests and setting their status, approvals,
 * confirming loot, trades and shop decisions, keys, invites, members,
 * sessions and encounters, settings, consent, deleting anything, account and
 * admin. A tool that would need one of them is refused here, before the
 * request leaves the device, whatever the domain code underneath does.
 */
const CONTENT_PUT = new RegExp(`^/api/campaigns/${ID}/content/${ID}$`);

/**
 * Kinds of campaign content the assistant stores (the `kind` of a content
 * PUT is plaintext): world register with what its entries belong to, journal, planning, quests (with their
 * DM part, the outsiders' veil and secret passages that `saveQuest` writes
 * along), codex, calendar, prepared encounters, shops with their DM part and the XP ledger. Item conditions,
 * rules content and its manifest, parties and everything else stay in the
 * app, even where the member's rights would allow them.
 */
export const ASSISTANT_CONTENT_KINDS: ReadonlySet<string> = new Set(['world', 'world_ties', 'journal', 'plan_folder', 'plan_entry', 'quest', 'quest_secret', 'quest_veil', 'text_fragment', 'wiki', 'calendar', 'encounter', 'shop', 'shop_secret', 'item', 'spell', 'creature', 'background', 'feat', 'species', 'class', 'subclass', 'language', 'advancements']);

const PROPOSALS = new RegExp(`^/api/campaigns/${ID}/proposals$`);
const PLAY_REQUESTS = new RegExp(`^/api/characters/${ID}/play-requests$`);
const INVENTORY = new RegExp(`^/api/campaigns/${ID}/inventory$`);
const NOTIFY = new RegExp(`^/api/campaigns/${ID}/advancement-notify$`);
const SHOP_ROWS = new RegExp(`^/api/campaigns/${ID}/shop-rows$`);
const SESSIONS = new RegExp(`^/api/campaigns/${ID}/sessions$`);
const NPCS = new RegExp(`^/api/campaigns/${ID}/npcs$`);
const NPC = new RegExp(`^/api/campaigns/${ID}/npcs/${ID}$`);

export const ASSISTANT_WRITES: readonly { method: string; path: RegExp }[] = [
  { method: 'POST', path: /^\/api\/auth\/login$/ },
  { method: 'POST', path: /^\/api\/auth\/mfa\/challenge$/ },
  { method: 'PUT', path: CONTENT_PUT },
  { method: 'PUT', path: new RegExp(`^/api/campaigns/${ID}/journal$`) },
  { method: 'POST', path: new RegExp(`^/api/campaigns/${ID}/planning-live$`) },
  { method: 'POST', path: /^\/api\/characters$/ },
  { method: 'PUT', path: new RegExp(`^/api/characters/${ID}/sections/[a-z_]+$`) },
  { method: 'PUT', path: PROPOSALS },
  { method: 'DELETE', path: PROPOSALS },
  { method: 'POST', path: PLAY_REQUESTS },
  { method: 'POST', path: INVENTORY },
  { method: 'POST', path: NOTIFY },
  { method: 'POST', path: SESSIONS },
  { method: 'POST', path: SHOP_ROWS },
  { method: 'POST', path: NPCS },
  { method: 'POST', path: NPC },
];

/** A JSON object body; anything unreadable counts as none */
function bodyObject(body: unknown): Record<string, unknown> | null {
  if (typeof body !== 'string') return null;
  try {
    const value: unknown = JSON.parse(body);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

/** What makes an NPC: the first revision of a section, sealed for the DM roles, then the end of its draft; never a later revision, a grant, revealing or assigning */
function makesNpc(body: unknown): boolean {
  const value = bodyObject(body);
  if (!value) return false;
  if (value.action === 'section') return isObject(value.envelope) && value.envelope.revision === 1 && typeof value.dmWrappedKey === 'string';
  return (value.action === 'status' && value.status === 'complete') || (value.action === 'combat' && value.combat === 'statblock');
}

/** The `kind` of a content PUT body */
function contentKind(body: unknown): string | null {
  const value = bodyObject(body)?.kind;
  return typeof value === 'string' ? value : null;
}

/** Reads always pass; a write only when it is one of the assistant's own, content only of its kinds */
export function mayRequest(method: string, url: URL, body?: unknown): boolean {
  const verb = method.toUpperCase();
  if (verb === 'GET' || verb === 'HEAD') return true;
  if (!ASSISTANT_WRITES.some((allowed) => allowed.method === verb && allowed.path.test(url.pathname))) return false;
  if (verb === 'PUT' && CONTENT_PUT.test(url.pathname)) return ASSISTANT_CONTENT_KINDS.has(contentKind(body) ?? '');
  // Taking back needs the revision that was sent, so an answered or changed proposal always stays
  if (verb === 'DELETE') return /^[1-9]\d{0,8}$/.test(url.searchParams.get('revision') ?? '');
  // New characters are drafts of the member's own: never parked in a campaign's reserve (handing over stays in the app)
  if (verb === 'POST' && url.pathname === '/api/characters') {
    const value = bodyObject(body);
    return value !== null && Object.keys(value).length === 0;
  }
  if (verb === 'POST') {
    if (NPCS.test(url.pathname)) return Object.keys(bodyObject(body) ?? { none: true }).length === 0;
    if (NPC.test(url.pathname)) return makesNpc(body);
    // Values of the play state, never a roll the player is asked to make
    if (PLAY_REQUESTS.test(url.pathname)) return bodyObject(body)?.kind === 'change';
    // One DM entry for one character; distributions, trades, shop and other decisions share the address
    if (INVENTORY.test(url.pathname)) {
      const value = bodyObject(body);
      return value !== null && hasOnly(value, ['distributionId', 'entries']) && value.distributionId === null && Array.isArray(value.entries) && value.entries.length === 1;
    }
    // Sessions of the past only; starting, planning and ending one stay in the app
    if (SESSIONS.test(url.pathname)) return bodyObject(body)?.action === 'backfill';
    // The two rows of a shop (goods, default stock); an order, an entry or papers that change hands would come beside them
    if (SHOP_ROWS.test(url.pathname)) {
      const value = bodyObject(body);
      return value !== null && hasOnly(value, ['rows']) && Array.isArray(value.rows) && value.rows.length > 0 && value.rows.every((row: unknown) => isObject(row) && (row.kind === 'shop' || row.kind === 'shop_secret'));
    }
    if (NOTIFY.test(url.pathname)) return bodyObject(body)?.kind === 'xp_awarded';
  }
  return true;
}

export const APP_ONLY = 'This action is only possible in the Campaign Realms app; the assistant does not do it. Ask the user to do it there.';

/** The server refuses writes of an assistant that is too old (plan 20261221_plan_next_stage/01_versioning.md, section 6) */
export const outdatedMessage = (base: URL): string =>
  `This assistant is too old to save, so nothing was written; reading still works. Ask the user to download the current one from ${new URL('/assistant', base).href} and restart it.`;

export interface Runtime {
  base: URL;
  jar: CookieJar;
  /** Called when the server answers 401 (the session was ended elsewhere) */
  onUnauthorized: (() => void) | null;
}

/**
 * Replaces the global fetch and storages. Every request goes to `base` only,
 * with the jar's cookies, the assistant's version and the Origin header Astro's CSRF check expects;
 * answers update the jar. Writes the assistant may not send are answered
 * with 403 here. Redirects are not followed, so cookies of every
 * step are kept.
 */
export function installRuntime(base: URL, nativeFetch: typeof fetch = globalThis.fetch.bind(globalThis)): Runtime {
  // Nobody looks at what the assistant saves (origin.ts)
  refuseUnconfirmed();
  const jar = new CookieJar();
  const runtime: Runtime = { base, jar, onUnauthorized: null };
  const wrapped: typeof fetch = async (input, init) => {
    const url = resolveTarget(input, base);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (!mayRequest(method, url, init?.body)) return Response.json({ success: false, error: APP_ONLY }, { status: 403 });
    if (method.toUpperCase() !== 'GET' && method.toUpperCase() !== 'HEAD' && isCancelled()) throw new CancelledError();
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
    if (jar.size > 0) headers.set('cookie', jar.header());
    headers.set('origin', base.origin);
    headers.set(CLIENT_HEADER, ownVersion());
    // For the member's list of devices, which knows these names (src/lib/auth/devices.ts)
    headers.set('user-agent', `CampaignRealmsAssistant (${SYSTEM_NAMES[process.platform] ?? ''})`);
    const response = await nativeFetch(url, { ...init, headers, redirect: 'manual' });
    jar.take(response.headers);
    if (response.status === 401) runtime.onUnauthorized?.();
    if (response.status === OUTDATED_STATUS) return Response.json({ success: false, code: OUTDATED_CODE, error: outdatedMessage(base) }, { status: OUTDATED_STATUS });
    return response;
  };
  globalThis.fetch = wrapped;
  Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: new MemoryStorage(), configurable: true });
  return runtime;
}
