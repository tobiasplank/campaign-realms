/**
 * End-to-end run of the assistant's MCP server (plan
 * 20261215_plan_claude_mcp_server.md, decided 2026-12-18) against the local
 * stack: starts `mcp/dist/realm-mcp.mjs` once as a Dungeon Master and once
 * as a player, signs in through the local connect page and calls every tool
 * the server lists. DM tools must work for the DM and be refused for the
 * player; app-only actions are never reachable. Writes are test content of
 * the given campaign, named "E2E ..."; the calendar is moved forward and
 * back again.
 *
 * Only for a server on this device ([WORK-5]): REALM_URL must be loopback.
 * Credentials of the local test accounts come from the environment and
 * are never printed:
 *   E2E_CAMPAIGN (public id), E2E_DM_IDENTIFIER, E2E_DM_PASSWORD, E2E_DM_VAULT,
 *   E2E_PLAYER_IDENTIFIER, E2E_PLAYER_PASSWORD, E2E_PLAYER_VAULT
 * Run: pnpm mcp:e2e (builds the server first; the dev server must run).
 */
import { spawn } from 'node:child_process';
import { setTimeout, clearTimeout } from 'node:timers';
import { fileURLToPath, URLSearchParams } from 'node:url';

const REALM_URL = process.env.REALM_URL ?? 'http://localhost:4321';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(REALM_URL).hostname)) {
  console.error('[mcp-e2e] REALM_URL must point at a server on this device.');
  process.exit(2);
}
/** Where the local stack keeps the mails it would send; a stack beside the first one has another port */
const INBOX = process.env.E2E_INBOX_URL ?? 'http://127.0.0.1:54324';
const need = (name) => {
  const value = process.env[name];
  if (!value) {
    console.error(`[mcp-e2e] Missing environment variable ${name}.`);
    process.exit(2);
  }
  return value;
};
const CAMPAIGN = need('E2E_CAMPAIGN');
const ACCOUNTS = {
  dm: { identifier: need('E2E_DM_IDENTIFIER'), password: need('E2E_DM_PASSWORD'), vault: need('E2E_DM_VAULT') },
  player: { identifier: need('E2E_PLAYER_IDENTIFIER'), password: need('E2E_PLAYER_PASSWORD'), vault: need('E2E_PLAYER_VAULT') },
};
const SERVER = fileURLToPath(new URL('../mcp/dist/realm-mcp.mjs', import.meta.url));
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const STAMP = new Date().toISOString().slice(0, 16).replace('T', ' ');

/** A JSON-RPC client over the server's stdio */
class Client {
  constructor() {
    this.next = 1;
    this.waiting = new Map();
    this.child = spawn(process.execPath, [SERVER], { env: { ...process.env, REALM_URL }, stdio: ['pipe', 'pipe', 'ignore'] });
    let buffer = '';
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        const message = JSON.parse(line);
        this.waiting.get(message.id)?.(message);
        this.waiting.delete(message.id);
      }
    });
  }

  request(method, params) {
    const id = this.next++;
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })}\n`);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${method} timed out`)), 60_000);
      this.waiting.set(id, (message) => {
        clearTimeout(timer);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      });
    });
  }

  async call(name, args = {}) {
    const result = await this.request('tools/call', { name, arguments: args });
    // A second, shorter part would hide the text from the model in some clients
    if (result.structuredContent !== undefined) throw new Error(`${name} answered with a structured part`);
    return { text: result.content?.map((part) => part.text).join('\n') ?? '', isError: result.isError === true };
  }

  close() {
    this.child.kill();
  }
}

/** The code of the mail this sign-in caused, from the local stack's inbox (accounts with an authenticator app can't be used here) */
async function mailedCode(since) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const { messages } = await (await globalThis.fetch(`${INBOX}/api/v1/messages?limit=5`)).json();
    for (const mail of messages.filter(({ Created }) => Date.parse(Created) >= since)) {
      const { Text } = await (await globalThis.fetch(`${INBOX}/api/v1/message/${mail.ID}`)).json();
      const code = /\b[2-9A-Z]{4}-[2-9A-Z]{4}\b/.exec(Text)?.[0];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('no code in the local inbox; accounts with an authenticator app cannot be used');
}

/** Signs in through the connect page as a browser would: one form per step */
async function signIn(client, account) {
  called.add('connect');
  const first = await client.call('connect');
  if (first.text.startsWith('Connected')) return;
  const url = first.text.match(/https?:\/\/\S+/)?.[0];
  if (!url) throw new Error('connect returned no sign-in link');
  const post = async (fields) => {
    const response = await globalThis.fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) });
    if (!response.ok) throw new Error(`sign-in step answered ${response.status}`);
    return response.text();
  };
  const since = Date.now();
  const page = await post({ identifier: account.identifier, password: account.password });
  if (page.includes('one-time-code')) await post({ code: await mailedCode(since) });
  await post({ vault: account.vault });
  const done = await client.call('connect');
  if (!done.text.startsWith('Connected')) throw new Error('not connected after signing in');
}

const results = [];
const called = new Set();

/** DM tools answer players with this; a refusal for another reason is a failure */
const DM_ONLY = /Only DMs may do this/;

/**
 * Runs one tool and checks the outcome: 'ok' (no error), 'refused' (an
 * error) or 'dm-only' (refused because the reader is no DM role)
 */
async function step(client, role, tool, args, expect = 'ok') {
  called.add(tool);
  const started = Date.now();
  let outcome;
  try {
    outcome = await client.call(tool, args);
  } catch (err) {
    outcome = { text: err.message, isError: true };
  }
  const pass = expect === 'ok' ? !outcome.isError : expect === 'dm-only' ? outcome.isError && DM_ONLY.test(outcome.text) : outcome.isError;
  // Only tool texts of failed steps are shown, cut short: they are messages of the server, never member content
  results.push({ role, tool, expect, pass, ms: Date.now() - started, note: pass ? '' : outcome.text.split('\n')[0].slice(0, 160) });
  return outcome;
}

/** A step whose answer must hold a text */
function expectText(role, tool, outcome, part) {
  const pass = outcome.text.includes(part);
  results.push({ role, tool, expect: 'text', pass, ms: 0, note: pass ? '' : `"${part}" is missing` });
}

const idOf = (outcome) => outcome.text.match(UUID)?.[0] ?? null;

async function runDm(client) {
  const c = { campaign: CAMPAIGN };
  await step(client, 'dm', 'list_campaigns');
  const status = await step(client, 'dm', 'campaign_status', c);
  if (!status.text.startsWith('The assistant is active')) throw new Error('the assistant is not ready in this campaign (switched off or a member has not agreed)');

  await step(client, 'dm', 'world_list', c);
  const place = idOf(await step(client, 'dm', 'world_save', { ...c, entries: [{ title: `E2E Market ${STAMP}`, type: 'building', summary: 'Test place of the MCP run.' }] }));
  const people = await step(client, 'dm', 'world_save', {
    ...c,
    entries: [
      { title: `E2E Merchant ${STAMP}`, type: 'person', places: [place], memberOf: [{ id: 'guild', rank: 'Member' }], ai: 'assisted' },
      { key: 'guild', title: `E2E Guild ${STAMP}`, type: 'organization', places: [place], seat: place, ranks: ['Head', 'Member'], article: 'Traders of the market.' },
    ],
  });
  const person = people.text.match(new RegExp(`(${UUID.source}) "E2E Merchant`, 'i'))?.[1] ?? null;
  const tree = await step(client, 'dm', 'world_list', { ...c, view: 'organizational' });
  expectText('dm', 'world_list', tree, `"E2E Merchant ${STAMP}" (person, gm, rank "Member")`);
  await step(client, 'dm', 'world_list', { ...c, branch: place });

  await step(client, 'dm', 'journal_list', c);
  const entry = idOf(await step(client, 'dm', 'journal_write', { ...c, scope: 'party', title: `E2E Entry ${STAMP}`, text: `We reached @[world:${place}].`, placeId: place }));
  await step(client, 'dm', 'journal_read', { ...c, id: entry });
  await step(client, 'dm', 'journal_append', { ...c, id: entry, text: 'A second paragraph.' });
  await step(client, 'dm', 'quick_note', { ...c, text: 'E2E quick note.' });
  const sessions = await step(client, 'dm', 'session_list', c);
  const sessionId = idOf(sessions);
  if (sessionId) await step(client, 'dm', 'session_report_write', { ...c, sessionId, text: 'E2E report paragraph.' });
  // A day of its own per run, far in the past; the same day twice is refused
  const day = new Date(Date.UTC(2015, 0, 1 + (Math.floor(Date.now() / 60_000) % 3000))).toISOString().slice(0, 10);
  const past = idOf(await step(client, 'dm', 'session_backfill', { ...c, date: day, title: `E2E Past session ${STAMP}` }));
  await step(client, 'dm', 'session_backfill', { ...c, date: day }, 'refused');
  await step(client, 'dm', 'session_backfill', { ...c, date: '2999-01-01' }, 'refused');
  await step(client, 'dm', 'session_report_write', { ...c, sessionId: past, text: 'What happened back then.' });

  await step(client, 'dm', 'plan_list', c);
  const plan = idOf(await step(client, 'dm', 'plan_write', { ...c, folderTitle: `E2E Folder ${STAMP}`, type: 'scene', title: 'E2E Scene', text: '# Opening\n\nThe market is busy.' }));
  await step(client, 'dm', 'plan_read', { ...c, id: plan });
  await step(client, 'dm', 'plan_append', { ...c, id: plan, text: 'More details.' });

  await step(client, 'dm', 'quest_list', c);
  const quest = idOf(await step(client, 'dm', 'quest_create', { ...c, title: `E2E Quest ${STAMP}`, summary: 'Find the lost crate.', originId: place, objectives: ['Ask around'], dmNotes: 'It is in the cellar.' }));
  await step(client, 'dm', 'quest_read', { ...c, id: quest });
  await step(client, 'dm', 'quest_update', { ...c, id: quest, appendDmNotes: 'The cook knows.', hiddenObjectives: ['Find the cook'], involvedIds: [person] });
  await step(client, 'dm', 'quest_update', { ...c, id: quest, status: 'completed' }, 'refused');

  await step(client, 'dm', 'codex_list', c);
  const article = idOf(await step(client, 'dm', 'codex_write', { ...c, title: `E2E Article ${STAMP}`, type: 'lore', text: 'Old tales.', worldId: place }));
  await step(client, 'dm', 'codex_read', { ...c, id: article });
  await step(client, 'dm', 'codex_append', { ...c, id: article, text: 'Newer tales.', ai: 'translated' });

  await step(client, 'dm', 'srd_search', { query: 'Langschwert', language: 'de' });
  await step(client, 'dm', 'srd_entry', { kind: 'item', slug: 'longsword' });
  await step(client, 'dm', 'rules_lookup', { query: 'prone' });

  await step(client, 'dm', 'homebrew_list', c);
  const blade = idOf(await step(client, 'dm', 'homebrew_create', { ...c, kind: 'item', name: `E2E Ashwood Blade ${STAMP}`, basis: 'own', description: 'A blade of pale wood.', template: 'longsword', data: { cost: 5000 } }));
  await step(client, 'dm', 'homebrew_create', { ...c, kind: 'item', name: 'E2E Broken', basis: 'own', data: { cost: -5 } }, 'refused');
  await step(client, 'dm', 'homebrew_create', { ...c, kind: 'creature', name: `E2E Ash Wolf ${STAMP}`, template: 'wolf', data: {}, basis: 'own' }, 'ok');

  await step(client, 'dm', 'homebrew_read', { ...c, id: blade });
  const sharper = { ...c, id: blade, description: 'A blade of pale wood, hard as steel.', data: { cost: 6000 } };
  const preview = await step(client, 'dm', 'homebrew_update', sharper);
  await step(client, 'dm', 'homebrew_update', { ...sharper, confirm: preview.text.match(/"confirm": "([0-9a-f]{10})"/)?.[1] ?? 'none' });
  await step(client, 'dm', 'homebrew_format', { kind: 'background' });
  // Classes and subclasses with features that act (plan 20261222_plan_assistant_gaps.md, section 4)
  await step(client, 'dm', 'homebrew_format', { kind: 'subclass' });
  const ember = { key: 'ember-step', level: 3, name: { en: 'Ember Step' }, description: { en: 'You leave a trail of sparks.' }, grants: [{ type: 'uses', key: 'ember-step', name: { en: 'Ember Step' }, amount: 'proficiency', recharge: 'short' }, { type: 'action', name: { en: 'Ember Step' }, cost: 'bonus', does: 'acts', acts: ['dash', 'hide'], use: 'ember-step' }] };
  await step(client, 'dm', 'homebrew_create', { ...c, kind: 'subclass', name: `E2E Way of Embers ${STAMP}`, basis: 'own', data: { class: 'monk', features: [ember] } });
  await step(client, 'dm', 'homebrew_create', { ...c, kind: 'subclass', name: 'E2E nowhere', basis: 'own', data: { class: 'embermonk', features: [ember] } }, 'refused');
  const guard = idOf(await step(client, 'dm', 'homebrew_create', { ...c, kind: 'class', name: `E2E Emberguard ${STAMP}`, basis: 'own', template: 'fighter', addFeatures: [ember] }));
  const later = { ...c, id: guard, addFeatures: [{ ...ember, level: 5 }] };
  const guardPlan = await step(client, 'dm', 'homebrew_update', later);
  await step(client, 'dm', 'homebrew_update', { ...later, confirm: guardPlan.text.match(/"confirm": "([0-9a-f]{10})"/)?.[1] ?? 'none' });
  await step(client, 'dm', 'homebrew_create', { ...c, kind: 'language', name: `E2E Marsh Speech ${STAMP}`, basis: 'own', description: 'Slow words for wet days.', data: { rarity: 'rare', script: { en: 'Knots' } } });

  const shop = idOf(
    await step(client, 'dm', 'shop_create', { ...c, name: `E2E Shop ${STAMP}`, placeId: place, merchantId: person, type: 'weaponsmith', goods: [{ item: 'Langschwert', quantity: 2, base: 3 }, { item: blade ?? 'x', quantity: 1 }] }),
  );
  await step(client, 'dm', 'shop_stock_add', { ...c, shopId: shop, goods: [{ item: 'rope', unlimited: true }] });
  await step(client, 'dm', 'shop_restock', { ...c, shopId: shop });
  await step(client, 'dm', 'shop_list', { ...c, details: true });

  await step(client, 'dm', 'npc_list', c);
  const captain = { ...c, name: `E2E Captain ${STAMP}`, role: 'Captain of the guard', story: { personality: 'Counts every coin twice.' }, statBlock: 'srd:bandit-captain' };
  const npc = idOf(await step(client, 'dm', 'npc_create', captain));
  const again = await step(client, 'dm', 'npc_create', captain);
  expectText('dm', 'npc_create', again, npc ?? 'none');
  expectText('dm', 'npc_read', await step(client, 'dm', 'npc_read', { ...c, id: npc }), 'Challenge Rating 2');
  await step(client, 'dm', 'npc_statblock', { ...c, id: npc, statBlock: 'wolf' }, 'refused');
  await step(client, 'dm', 'npc_create', { ...c, name: `E2E Nobody ${STAMP}`, statBlock: 'E2E no such creature' }, 'refused');
  await step(client, 'dm', 'npc_create', { ...c, name: `E2E Nobody ${STAMP}`, story: { secrets: 'E2E' } }, 'refused');
  const plain = idOf(await step(client, 'dm', 'npc_create', { ...c, name: `E2E Baker ${STAMP}` }));
  await step(client, 'dm', 'npc_statblock', { ...c, id: plain, statBlock: 'commoner' });
  expectText('dm', 'npc_read', await step(client, 'dm', 'npc_read', { ...c, id: plain }), 'Stat block');

  await step(client, 'dm', 'encounter_list', c);
  await step(client, 'dm', 'encounter_prepare', { ...c, name: `E2E Ambush ${STAMP}`, placeId: place, opponents: [{ monster: 'Wolf', count: 2 }] });
  await step(client, 'dm', 'encounter_state', c);

  const roster = await step(client, 'dm', 'campaign_roster', c);
  const fighter = roster.text.match(/@\[character:([0-9a-f-]{36})\]/)?.[1];
  if (fighter) await step(client, 'dm', 'encounter_prepare', { ...c, name: `E2E Duel ${STAMP}`, opponents: [{ monster: 'Wolf' }], participants: [{ kind: 'character', who: fighter }] });
  const calendar = await step(client, 'dm', 'calendar_get', c);
  const moved = await step(client, 'dm', 'calendar_advance', { ...c, days: 1 }, /no in-game calendar/.test(calendar.text) ? 'refused' : 'ok');
  if (!moved.isError) await step(client, 'dm', 'calendar_advance', { ...c, days: -1 });
  await step(client, 'dm', 'chat_read', c);
  await step(client, 'dm', 'log_read', c);

  await step(client, 'dm', 'import_apply', {
    ...c,
    world: [{ key: 'well', title: `E2E Well ${STAMP}`, type: 'building', parentId: place }],
    journal: [{ scope: 'private', title: `E2E Import ${STAMP}`, text: 'Imported note.' }],
  });

  await step(client, 'dm', 'character_options', { kind: 'class' });
  await step(client, 'dm', 'character_options', { ...c, kind: 'feat', query: 'alert' });
  // Only the preview: without the code nothing is written, and a wrong code is refused
  const character = roster.text.match(/@\[character:([0-9a-f-]{36})\]/)?.[1];
  if (character) {
    await step(client, 'dm', 'character_read', { ...c, id: character });
    const change = { ...c, id: character, story: { ideals: `E2E ideal ${STAMP}` }, alignment: 'neutral-good', details: { age: '31' } };
    await step(client, 'dm', 'character_update', change);
    await step(client, 'dm', 'character_update', { ...change, confirm: '0000000000' }, 'refused');
    // Nothing was written, so there is nothing to take back
    await step(client, 'dm', 'character_undo', { ...c, id: character });
  }
  await step(client, 'dm', 'character_list');
}

async function runPlayer(client) {
  const c = { campaign: CAMPAIGN };
  await step(client, 'player', 'list_campaigns');
  const status = await step(client, 'player', 'campaign_status', c);
  if (!status.text.startsWith('The assistant is active')) throw new Error('the assistant is not ready in this campaign (switched off or a member has not agreed)');
  await step(client, 'player', 'world_list', c);
  await step(client, 'player', 'journal_list', c);
  await step(client, 'player', 'journal_write', { ...c, scope: 'private', title: `E2E Player note ${STAMP}`, text: 'Only mine.' });
  await step(client, 'player', 'shop_list', c);
  await step(client, 'player', 'calendar_get', c);
  await step(client, 'player', 'campaign_roster', c);
  await step(client, 'player', 'encounter_state', c);
  await step(client, 'player', 'chat_read', c);
  await step(client, 'player', 'npc_list', c);
  // DM tools: refused for players
  for (const [tool, args] of [
    ['world_save', { ...c, entries: [{ title: 'E2E nope', type: 'building' }] }],
    ['plan_list', c],
    ['quest_list', c],
    ['codex_list', c],
    ['quest_create', { ...c, title: 'E2E nope' }],
    ['shop_create', { ...c, name: 'E2E nope' }],
    ['homebrew_list', c],
    ['homebrew_create', { ...c, kind: 'item', name: 'E2E nope', basis: 'own', template: 'rope' }],
    ['homebrew_read', { ...c, id: '00000000-0000-4000-8000-000000000000' }],
    ['homebrew_update', { ...c, id: '00000000-0000-4000-8000-000000000000', name: 'E2E nope' }],
    ['quest_update', { ...c, id: '00000000-0000-4000-8000-000000000000', dmNotes: 'E2E nope' }],
    ['session_backfill', { ...c, date: '2015-01-01' }],
    ['encounter_prepare', { ...c, name: 'E2E nope' }],
    ['npc_create', { ...c, name: 'E2E nope' }],
    ['npc_statblock', { ...c, id: '00000000-0000-4000-8000-000000000000', statBlock: 'wolf' }],
    ['calendar_advance', { ...c, days: 1 }],
    ['character_update', { ...c, id: '00000000-0000-4000-8000-000000000000', xp: 1 }],
    ['character_undo', { ...c, id: '00000000-0000-4000-8000-000000000000' }],
  ]) await step(client, 'player', tool, args, 'dm-only');

  const characters = await step(client, 'player', 'character_list');
  const own = idOf(characters);
  if (own) {
    await step(client, 'player', 'character_read', { id: own, campaign: CAMPAIGN });
    await step(client, 'player', 'character_notes_append', { id: own, text: `E2E note ${STAMP}` });
  }
}

async function run(role, account, body) {
  const client = new Client();
  try {
    await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'mcp-e2e', version: '1' } });
    client.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    const listed = await client.request('tools/list');
    await signIn(client, account);
    await body(client);
    return listed.tools.map((tool) => tool.name);
  } catch (err) {
    results.push({ role, tool: '(run)', expect: 'ok', pass: false, ms: 0, note: err.message });
    return [];
  } finally {
    client.close();
  }
}

const tools = await run('dm', ACCOUNTS.dm, runDm);
await run('player', ACCOUNTS.player, runPlayer);

// Tools a test account can't reach on purpose: a new character is a draft that stays (character_create)
const SKIPPED = new Set(['character_create']);
const missing = tools.filter((tool) => !called.has(tool) && !SKIPPED.has(tool));

for (const result of results) console.log(`${result.pass ? 'ok  ' : 'FAIL'} ${result.role.padEnd(6)} ${result.tool.padEnd(22)} ${result.expect.padEnd(8)} ${String(result.ms).padStart(5)} ms ${result.note}`);
if (missing.length) console.log(`Not called: ${missing.join(', ')}`);
const failed = results.filter((result) => !result.pass).length;
console.log(`${results.length - failed} of ${results.length} steps passed.`);
process.exit(failed || missing.length ? 1 : 0);
