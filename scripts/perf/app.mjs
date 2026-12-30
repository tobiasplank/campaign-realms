/**
 * The application's own modules in Node (plan 20261221_plan_next_stage/04,
 * phase P1): Vite loads `src/lib` unchanged, and a small browser runtime gives
 * it cookies and storages in memory, like `mcp/src/runtime.ts` does for the
 * assistant. Requests go to the local production server only.
 */
/* global Request, Headers, fetch */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createViteServer as createServer } from 'vitest/node';
import { BASE, mailOf, ROOT } from './common.mjs';
import { buildNumbers } from '../versions/git.ts';

class MemoryStorage {
  #items = new Map();
  get length() {
    return this.#items.size;
  }
  clear() {
    this.#items.clear();
  }
  getItem(key) {
    return this.#items.get(key) ?? null;
  }
  key(index) {
    return [...this.#items.keys()][index] ?? null;
  }
  removeItem(key) {
    this.#items.delete(key);
  }
  setItem(key, value) {
    this.#items.set(key, String(value));
  }
}

/** Opens the application's modules; `load` imports one by its path in the repository */
export async function openApp() {
  const { app, minClient } = buildNumbers(ROOT);
  const vite = await createServer({
    root: ROOT,
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    define: { __REALM_VERSION__: JSON.stringify(app), __REALM_MIN_CLIENT__: JSON.stringify(minClient) },
  });
  return { load: (path) => vite.ssrLoadModule(`/${path}`), close: () => vite.close(), version: app };
}

/** One signed-in member at a time: `use(name)` changes the cookies every request carries */
export function installRuntime(version) {
  const native = globalThis.fetch.bind(globalThis);
  const jars = new Map();
  let jar = new Map();
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), BASE);
    if (url.origin !== new URL(BASE).origin) throw new Error('Refusing a request to another origin');
    const headers = new Headers(init?.headers);
    if (jar.size > 0) headers.set('cookie', [...jar].map(([name, value]) => `${name}=${value}`).join('; '));
    headers.set('origin', new URL(BASE).origin);
    headers.set('X-Realm-Version', version);
    const response = await native(url, { ...init, headers, redirect: 'manual' });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      const eq = pair.indexOf('=');
      const value = pair.slice(eq + 1).trim();
      if (!value || /max-age=0/i.test(line)) jar.delete(pair.slice(0, eq).trim());
      else jar.set(pair.slice(0, eq).trim(), value);
    }
    return response;
  };
  for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(globalThis, name, { value: new MemoryStorage(), configurable: true });
  return {
    use(name) {
      if (!jars.has(name)) jars.set(name, new Map());
      jar = jars.get(name);
    },
  };
}

/**
 * Signs members in and unlocks their keys; `act(name)` makes one the acting
 * member. New accounts get a key vault.
 */
export function createMembers({ runtime, identityLib, vaultLib, memory, keysLib, password, vault }) {
  const identities = new Map();
  const post = async (path, body, method = 'POST') => {
    const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    const answer = await response.json().catch(() => null);
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(answer)?.slice(0, 200)}`);
    return answer;
  };
  const act = async (name) => {
    runtime.use(name);
    keysLib.forgetCampaignKeys();
    const known = identities.get(name);
    if (known) {
      memory.cryptoMemoryStore.setIdentity(known.userId, known.privateKeys, known.publicKeys);
      return known;
    }
    memory.cryptoMemoryStore.lock();
    const { user } = await post('/api/auth/login', { identifier: mailOf(name), password });
    const state = await identityLib.loadIdentityState(user.id);
    const identity = state.state === 'missing' ? (await vaultLib.createIdentity(user.id, vault)).identity : state.state === 'locked' ? await vaultLib.unlockIdentity(user.id, vault, state) : state.identity;
    identities.set(name, identity);
    return identity;
  };
  return { act, post, identities };
}

/** The SRD in the form the rules engine reads */
export function readRules(rulesContent) {
  const files = { class: 'classes', subclass: 'subclasses', species: 'species', background: 'backgrounds', feat: 'feats', item: 'items', language: 'languages', spell: 'spells' };
  return rulesContent.createRulesContent(Object.entries(files).flatMap(([kind, file]) => JSON.parse(readFileSync(join(ROOT, `src/data/srd/5.2.1/${file}.json`), 'utf8')).map((row) => ({ kind, ...row }))));
}
