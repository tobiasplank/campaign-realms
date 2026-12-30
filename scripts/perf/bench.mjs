/**
 * Work the browser does without drawing (plan
 * documentation/20261221_plan_next_stage/04_audit_speed_and_structure.md,
 * phase P2): keys and decryption, the running fight and the sheet of a level
 * 20 character, each with the application's own functions and the data of the
 * measuring campaign. Times are those of this device; a middle phone needs
 * about four times as long, a weak one six times.
 *
 * Run: node scripts/perf/bench.mjs (after seed.mjs, same environment)
 */
/* global performance, fetch, Response */
import { createMembers, installRuntime, openApp, readRules } from './app.mjs';
import { DM, median, need, readState, seeded, writeResult } from './common.mjs';
import { fightEvents } from './fight.mjs';

const PASSWORD = need('PERF_PASSWORD');
const VAULT = need('PERF_VAULT');
const { large } = readState();
const app = await openApp();
const runtime = installRuntime(app.version);
const [identityLib, vaultLib, memory, keysLib, client, sharing, wiki, quests, inventory, kdf, encounters, state, fightLog, conceal, report, currency, conditions, carried, rulesContent, derive, choices, shared] = await Promise.all(
  [
    'src/lib/crypto/identity.ts', 'src/lib/crypto/vaultActions.ts', 'src/lib/crypto/memoryStore.ts', 'src/lib/campaign/keys.ts', 'src/lib/characters/client.ts', 'src/lib/characters/sharing.ts', 'src/lib/wiki/store.ts', 'src/lib/quests/index.ts',
    'src/lib/campaign/inventoryStore.ts', 'src/lib/crypto/vaultKdf.ts', 'src/lib/encounters/client.ts', 'src/lib/encounters/state.ts', 'src/lib/encounters/fightLog.ts', 'src/lib/encounters/conceal.ts', 'src/lib/encounters/report.ts',
    'src/lib/campaign/currency.ts', 'src/lib/items/conditions.ts', 'src/lib/items/carried.ts', 'src/lib/rules/srd521/content.ts', 'src/lib/rules/srd521/derive.ts', 'src/lib/rules/srd521/choices.ts', 'src/lib/api/shared.ts',
  ].map(app.load),
);
const { act } = createMembers({ runtime, identityLib, vaultLib, memory, keysLib, password: PASSWORD, vault: VAULT });

const rows = [];
/** Runs `work` until the numbers are steady and keeps the median and the worst */
async function measure(name, work, { runs = 15, warm = 3, note = '' } = {}) {
  for (let index = 0; index < warm; index++) await work();
  const times = [];
  for (let index = 0; index < runs; index++) {
    const start = performance.now();
    await work();
    times.push(performance.now() - start);
  }
  const row = { name, median: Number(median(times).toFixed(2)), worst: Number(Math.max(...times).toFixed(2)), note };
  rows.push(row);
  console.log(`[perf] ${name}: ${row.median} ms (worst ${row.worst})${note ? `, ${note}` : ''}`);
}

try {
  const id = large.id;
  const dm = await act(DM);

  // Keys
  await measure('Argon2id, vault password', () => kdf.deriveVaultKeyArgon2id(VAULT, new Uint8Array(16)), { runs: 7, warm: 1, note: 'without a worker' });
  const keyState = await fetch(`/api/campaigns/${id}/keys`).then((response) => response.text());
  await measure('ensureCampaignKeys with request', () => keysLib.ensureCampaignKeys(id, dm), { note: `answer ${Math.round(keyState.length / 1024)} KB` });
  const keys = await keysLib.ensureCampaignKeys(id, dm);

  // Answers from memory, so the numbers below hold only the work of the browser
  const live = globalThis.fetch;
  const answers = new Map();
  const fromMemory = async (input, init) => {
    if (init?.method && init.method !== 'GET') return live(input, init);
    const key = String(input);
    if (!answers.has(key)) answers.set(key, await live(input, init).then(async (response) => ({ status: response.status, headers: [...response.headers].filter(([name]) => name === 'content-type'), body: await response.text() })));
    const { status, headers, body } = answers.get(key);
    return new Response(body, { status, headers });
  };
  globalThis.fetch = fromMemory;
  await measure('ensureCampaignKeys, work only', () => keysLib.ensureCampaignKeys(id, dm));
  await measure('Wiki: open 200 articles', () => wiki.loadWiki(id, keys, dm), { runs: 7 });
  await measure('Quests: open 100 with secrets', () => quests.loadQuestBook(id, keys, dm), { runs: 7 });

  // Ledger
  const top = large.heroes.find((hero) => hero.level === 20);
  const all = await inventory.fetchInventory(id, large.heroes.map((hero) => hero.id));
  const own = await inventory.fetchInventory(id, [top.id]);
  await measure(`Ledger: open ${own.entries.length} entries of one character`, () => (shared.dropAllShared(), inventory.openInventory(id, own, { kind: 'dm', keys })), { runs: 3, warm: 1, note: 'one after the other, without workers' });
  await measure(`Ledger: open all ${all.entries.length} entries`, () => (shared.dropAllShared(), inventory.openInventory(id, all, { kind: 'dm', keys })), { runs: 3, warm: 0, note: 'one after the other, without workers' });

  // Fight
  await measure('Fight: load and open 1,500 events', () => (shared.dropAllShared(), encounters.loadRunningEncounter(id, dm)), { runs: 7, note: 'answer from memory' });
  const loaded = await encounters.loadRunningEncounter(id, dm);
  const first = state.deriveState(loaded.events, loaded.authority);
  const heroesOf = Object.fromEntries(loaded.authority.owners);
  const start = loaded.events.filter((entry) => entry.seq <= 40 && ['start', 'join', 'stats', 'inits'].includes(entry.event.t));
  const longer = (count) => [...start, ...fightEvents({ combatants: first.combatants, owners: heroesOf, dm: dm.userId, first: start.at(-1).seq + 1, count: count - start.length, random: seeded(7) }).map((entry) => ({ ...entry, createdAt: loaded.events[0].createdAt }))];
  for (const count of [100, 1500, 5000]) {
    const events = count === 1500 ? loaded.events : longer(count);
    await measure(`deriveState with ${events.length} events`, () => state.deriveState(events, loaded.authority), { runs: 25 });
  }
  await measure('playerView, 25 combatants', () => conceal.playerView(first, () => 'x'), { runs: 25 });
  await measure('fightLog, last 20 entries', () => fightLog.fightLog(first, 'all', { mine: () => false }, 20), { runs: 25 });
  await measure('buildReport', () => report.buildReport(first), { runs: 25 });

  // Sheet
  globalThis.fetch = live;
  const rules = readRules(rulesContent);
  for (const level of [1, 10, 20]) {
    const hero = large.heroes.find((entry) => entry.level === level);
    const record = await client.fetchCampaignCharacter(id, hero.publicId);
    const sheet = await sharing.openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, keys);
    const { build } = sheet.value;
    await measure(`Sheet level ${level}: derive`, () => derive.deriveCharacterSheet(build, rules), { runs: 25 });
    await measure(`Sheet level ${level}: resolve choices`, () => choices.resolveBuild(build, rules), { runs: 25 });
    if (level !== 20) continue;
    const opened = await inventory.openInventory(id, await inventory.fetchInventory(id, [record.id]), { kind: 'dm', keys });
    const book = currency.defaultCurrencyBook();
    const settings = conditions.defaultConditionSettings();
    await measure(`Sheet level 20: count ${opened.entries.length} ledger entries`, () => inventory.countingChanges(opened.entries, record.id, book, null), { runs: 7 });
    const changes = inventory.countingChanges(opened.entries, record.id, book, null);
    await measure('Sheet level 20: as played (ledger, worn, rests)', () => carried.campaignPlaySheet(build, rules, { ledger: { changes, book, conditions: settings }, play: { equipped: {}, attuned: [] } }), { runs: 15 });
  }
  writeResult('bench.json', { rows });
} finally {
  await app.close();
}
// Something of the application keeps the process alive
process.exit();
