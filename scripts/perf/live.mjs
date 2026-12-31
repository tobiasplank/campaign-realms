/**
 * What happens while the campaign is open (plan
 * documentation/20261221_plan_next_stage/04_audit_speed_and_structure.md,
 * phase P2): how long an event of the fight takes until another member sees
 * it, what every open page loads for one event, what an untouched page asks
 * for and how the memory grows over many events. Adds rolls to the fight of the large measuring
 * campaign; run it after pages.mjs.
 *
 * Run: node scripts/perf/live.mjs [--events=100] [--idle=120]
 */
/* global setTimeout, document */
import { createMembers, installRuntime, openApp } from './app.mjs';
import { FRONT, openProfile, PROFILES } from './browser.mjs';
import { DM, median, need, readState, writeResult } from './common.mjs';

const option = (name, fallback) => Number(process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1] ?? fallback);
const EVENTS = option('events', 100);
const IDLE = option('idle', 120);
const { large } = readState();
const base = `/campaigns/${large.publicId}`;
const top = large.heroes.find((hero) => hero.level === 20);
const app = await openApp();
const runtime = installRuntime(app.version);
const [identityLib, vaultLib, memory, keysLib, encounters] = await Promise.all(['src/lib/crypto/identity.ts', 'src/lib/crypto/vaultActions.ts', 'src/lib/crypto/memoryStore.ts', 'src/lib/campaign/keys.ts', 'src/lib/encounters/client.ts'].map(app.load));
const { act } = createMembers({ runtime, identityLib, vaultLib, memory, keysLib, password: need('PERF_PASSWORD'), vault: need('PERF_VAULT') });

/** An open page with a count of what it asks the server for */
async function watch(name, profile, member, path) {
  const opened = await openProfile(profile, member, `live-${name}`);
  const page = await opened.context.newPage();
  const cdp = await opened.context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Performance.enable');
  const seen = { requests: 0, bytes: 0, urls: {} };
  const own = new Map();
  cdp.on('Network.requestWillBeSent', ({ requestId, request }) => {
    if (!request.url.includes('/api/') || request.url.includes('/api/events')) return;
    seen.requests++;
    const url = request.url.replace(FRONT, '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>').slice(0, 90);
    seen.urls[url] = (seen.urls[url] ?? 0) + 1;
    own.set(requestId, true);
  });
  cdp.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => { if (own.has(requestId)) seen.bytes += encodedDataLength; });
  await page.goto(`${FRONT}${path}`);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(4000);
  if (PROFILES[profile].cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: PROFILES[profile].cpu });
  return {
    name, page, cdp, close: () => opened.context.close(),
    take: () => { const now = { requests: seen.requests, bytes: seen.bytes, urls: { ...seen.urls } }; Object.assign(seen, { requests: 0, bytes: 0, urls: {} }); return now; },
    heap: async () => { await cdp.send('HeapProfiler.collectGarbage'); return (await cdp.send('Runtime.getHeapUsage')).usedSize; },
  };
}

const result = {};
try {
  const dm = await act(DM);
  const keys = await keysLib.ensureCampaignKeys(large.id, dm);
  const pages = [
    await watch('fight-dm', 'desktop', DM, `${base}/fight`),
    await watch('fight-player', 'middle', top.owner, `${base}/fight`),
    await watch('dashboard-player', 'desktop', large.heroes[1].owner, base),
    await watch('sheet-player', 'desktop', large.heroes[2].owner, `/characters/${large.heroes[2].publicId}`),
  ];

  // Nobody does anything
  for (const page of pages) page.take();
  await new Promise((done) => setTimeout(done, IDLE * 1000));
  result.idle = Object.fromEntries(pages.map((page) => { const { requests, urls } = page.take(); return [page.name, { perMinute: requests / (IDLE / 60), urls }]; }));
  for (const [name, { perMinute }] of Object.entries(result.idle)) console.log(`[perf] ${name}, untouched: ${perMinute.toFixed(1)} requests a minute`);

  // One event after the other, each with its own label
  const heap = [Object.fromEntries(await Promise.all(pages.map(async (page) => [page.name, await page.heap()])))];
  const watched = pages.slice(0, 2);
  const delays = Object.fromEntries(watched.map((page) => [page.name, []]));
  let sent = 0;
  for (let index = 0; index < EVENTS; index++) {
    const label = `Messwurf ${Date.now() % 1e7}`;
    const timed = index < 15;
    const start = Date.now();
    const seen = timed ? watched.map((page) => page.page.waitForFunction((text) => document.body.textContent.includes(text), label, { timeout: 60_000, polling: 30 }).then(() => delays[page.name].push(Date.now() - start), () => delays[page.name].push(60_000))) : [];
    await encounters.appendEvents(large.id, large.fight.id, keys, [{ scope: 'all', event: { t: 'roll', label, roll: { formula: '1d20', dice: [11], mod: 0 } } }]);
    sent++;
    await Promise.all(seen);
    // At most 60 events a minute
    await new Promise((done) => setTimeout(done, timed ? 2500 : 1050));
    if (index === 14) result.perEvent = Object.fromEntries(pages.map((page) => { const { requests, bytes, urls } = page.take(); return [page.name, { requests: requests / sent, kb: bytes / sent / 1024, urls }]; }));
    if ((index + 1) % 25 === 0) heap.push(Object.fromEntries(await Promise.all(pages.map(async (page) => [page.name, await page.heap()]))));
  }
  result.visible = Object.fromEntries(Object.entries(delays).map(([name, list]) => [name, { median: median(list), worst: Math.max(...list) }]));
  result.heap = heap;
  for (const [name, { median: middle, worst }] of Object.entries(result.visible)) console.log(`[perf] event visible on ${name}: ${middle} ms (worst ${worst})`);
  for (const [name, { requests, kb }] of Object.entries(result.perEvent)) console.log(`[perf] ${name}, one event: ${requests.toFixed(1)} requests, ${Math.round(kb)} KB`);
  for (const page of pages) console.log(`[perf] ${page.name}, memory: ${heap.map((step) => Math.round(step[page.name] / 1024 / 1024)).join(', ')} MB after every 25 events`);
  for (const page of pages) await page.close();
  writeResult('live.json', result);
} finally {
  await app.close();
}
// The session keeps timers that would hold the process
process.exit();
