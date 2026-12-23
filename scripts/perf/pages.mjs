/**
 * Page speed in a real browser (plan
 * documentation/20261221_plan_next_stage/04_audit_speed_and_structure.md,
 * phase P1): opens every important page of the measuring campaigns with three
 * profiles (desktop, middle phone, weak phone), each several times as a first
 * visit (empty browser cache) and as a return visit, and stores the times,
 * the bytes and the number of requests. Goes through proxy.mjs, which
 * compresses like the servers in front of the live site.
 *
 * "Usable" is the moment from which the page shows at least nine tenths of
 * the text it ends up with; nothing in the application has to be changed
 * for that.
 *
 * Run: node scripts/perf/pages.mjs [--profile=middle] [--runs=5]
 *      [--campaign=large|small] [--only=dashboard,fight] [--out=pages.json]
 * PERF_PLAYWRIGHT names the folder of playwright-core, PERF_CHROME the
 * browser; both stay outside the repository.
 */
/* global window, PerformanceObserver, document, performance, setInterval, location */
import { FRONT, openProfile, PROFILES } from './browser.mjs';
import { DM, median, readState, writeResult } from './common.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')).map(([key, value]) => [key, value ?? '1']));
const RUNS = Number(args.runs ?? 5);
const state = readState();
const campaign = state[args.campaign ?? 'large'];
const base = `/campaigns/${campaign.publicId}`;
const heroes = [...campaign.heroes].sort((a, b) => a.level - b.level);
const top = heroes.at(-1);
const lowest = heroes[0];

const PAGES = [
  { id: 'login', path: '/login', member: null },
  { id: 'home', path: '/dashboard', member: DM },
  { id: 'dashboard', path: base, member: DM },
  { id: 'dashboard-player', path: base, member: top.owner },
  { id: 'sheet-20', path: `/characters/${top.publicId}`, member: top.owner },
  { id: 'sheet-low', path: `/characters/${lowest.publicId}`, member: lowest.owner },
  { id: 'review-20', path: `${base}/players/${top.publicId}/review`, member: DM },
  { id: 'fight', path: `${base}/fight`, member: DM },
  { id: 'fight-player', path: `${base}/fight`, member: top.owner },
  { id: 'encounters', path: `${base}/encounters`, member: DM },
  { id: 'players', path: `${base}/players`, member: DM },
  { id: 'world', path: `${base}/world`, member: DM },
  { id: 'codex', path: `${base}/codex`, member: DM },
  { id: 'quests', path: `${base}/quests`, member: DM },
  { id: 'shops', path: `${base}/shops`, member: DM },
  { id: 'journal', path: `${base}/journal`, member: DM },
  { id: 'planning', path: `${base}/planning`, member: DM },
  { id: 'logs', path: `${base}/logs`, member: DM },
  { id: 'content', path: `${base}/content`, member: DM },
  { id: 'settings', path: `${base}/settings`, member: DM },
  { id: 'catalog', path: '/catalog', member: DM },
  { id: 'wizard', path: '/characters/new', member: top.owner },
  { id: 'versions', path: '/versions', member: DM },
];

/** Runs in every page before its own scripts */
function observe() {
  const seen = { lcp: 0, lcpWhat: '', cls: 0, fcp: 0, inp: 0, long: 0, longest: 0, blocked: 0, text: [] };
  window.__perf = seen;
  const watch = (type, run, more) => new PerformanceObserver((list) => list.getEntries().forEach(run)).observe({ type, buffered: true, ...more });
  watch('largest-contentful-paint', (entry) => {
    seen.lcp = entry.startTime;
    seen.lcpWhat = `${entry.element?.tagName ?? ''}.${String(entry.element?.className ?? '').slice(0, 60)}`;
  });
  watch('layout-shift', (entry) => { if (!entry.hadRecentInput) seen.cls += entry.value; });
  watch('paint', (entry) => { if (entry.name === 'first-contentful-paint') seen.fcp = entry.startTime; });
  watch('event', (entry) => { if (entry.interactionId) seen.inp = Math.max(seen.inp, entry.duration); }, { durationThreshold: 16 });
  watch('longtask', (entry) => { seen.long += entry.duration; seen.longest = Math.max(seen.longest, entry.duration); seen.blocked += entry.duration - 50; });
  const measure = () => {
    const length = document.body?.textContent.length ?? 0;
    if (length !== seen.text.at(-1)?.[1]) seen.text.push([performance.now(), length]);
  };
  setInterval(measure, 50);
}

/** Opens a page and waits until nothing moves any more */
async function visit({ context, profile }, path, fresh, act) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.name));
  await page.addInitScript(observe);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Performance.enable');
  if (fresh) await cdp.send('Network.clearBrowserCache');
  if (profile.network) await cdp.send('Network.emulateNetworkConditions', profile.network);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
  const open = new Map();
  const files = [];
  let last = Date.now();
  const began = Date.now();
  cdp.on('Network.requestWillBeSent', ({ requestId, request, type }) => {
    if (request.url.startsWith('data:') || request.url.startsWith('blob:') || request.url.includes('/api/events') || request.url.includes('live')) return;
    // The end of a worker's script is reported to the worker, not to the page
    if (/\.worker[^/]*\.js/.test(request.url)) return;
    open.set(requestId, { url: request.url.replace(FRONT, ''), type, at: Date.now() - began });
    last = Date.now();
  });
  cdp.on('Network.responseReceived', ({ requestId, response }) => {
    const entry = open.get(requestId);
    if (entry) Object.assign(entry, { status: response.status, cached: response.fromDiskCache === true || response.fromPrefetchCache === true });
  });
  const finish = ({ requestId, encodedDataLength = 0 }) => {
    const entry = open.get(requestId);
    if (!entry) return;
    open.delete(requestId);
    files.push({ ...entry, bytes: encodedDataLength, end: Date.now() - began });
    last = Date.now();
  };
  cdp.on('Network.loadingFinished', finish);
  cdp.on('Network.loadingFailed', finish);
  cdp.on('Network.requestServedFromCache', ({ requestId }) => { const entry = open.get(requestId); if (entry) entry.cached = true; });
  const response = await page.goto(`${FRONT}${path}`, { waitUntil: 'commit', timeout: 60_000 });
  const deadline = Date.now() + 120_000;
  for (;;) {
    await page.waitForTimeout(250);
    const quiet = open.size === 0 && Date.now() - last > 1500;
    const still = quiet && (await page.evaluate(() => performance.now() - (window.__perf.text.at(-1)?.[0] ?? 0) > 1500));
    if (still || Date.now() > deadline) break;
  }
  const seen = await page.evaluate(() => ({ ...window.__perf, ttfb: performance.getEntriesByType('navigation')[0].responseStart, dom: document.getElementsByTagName('*').length, path: location.pathname }));
  const acted = act ? await act(page, cdp) : undefined;
  const { metrics } = await cdp.send('Performance.getMetrics');
  const metric = (name) => metrics.find((entry) => entry.name === name)?.value ?? 0;
  await page.close();
  const final = seen.text.at(-1)?.[1] ?? 0;
  let usable = 0;
  for (const [at, length] of seen.text) {
    if (length < final * 0.9) usable = 0;
    else if (!usable) usable = at;
  }
  const kind = (test) => files.filter(test);
  const sum = (list) => list.reduce((total, file) => total + file.bytes, 0);
  const api = kind((file) => file.url.startsWith('/api/') && !file.url.startsWith('/api/assets'));
  return {
    status: response?.status(), path: seen.path, ttfb: seen.ttfb, fcp: seen.fcp, lcp: seen.lcp, lcpWhat: seen.lcpWhat, cls: seen.cls, usable, blocked: seen.blocked, longest: seen.longest, dom: seen.dom, script: metric('ScriptDuration') * 1000, heap: metric('JSHeapUsedSize'),
    requests: files.length, api: api.length, apiEnd: Math.max(0, ...api.map((file) => file.end)), bytes: sum(files), js: sum(kind((file) => file.type === 'Script')), css: sum(kind((file) => file.type === 'Stylesheet')), font: sum(kind((file) => file.type === 'Font')), image: sum(kind((file) => file.type === 'Image')), html: sum(kind((file) => file.type === 'Document')), apiBytes: sum(api),
    errors, files, ...(acted === undefined ? {} : { acted }),
  };
}

const summary = (runs) => {
  const keys = ['ttfb', 'fcp', 'lcp', 'cls', 'usable', 'blocked', 'longest', 'dom', 'script', 'heap', 'requests', 'api', 'apiEnd', 'bytes', 'js', 'css', 'font', 'image', 'html', 'apiBytes'];
  return Object.fromEntries(keys.map((key) => { const values = runs.map((run) => run[key]); return [key, { median: median(values), worst: Math.max(...values) }]; }));
};

const only = args.only?.split(',');
const pages = PAGES.filter((page) => !only || only.includes(page.id));
const result = { campaign: campaign.title, runs: RUNS, profiles: {} };
for (const name of args.profile ? args.profile.split(',') : Object.keys(PROFILES)) {
  const out = (result.profiles[name] = { unlock: {}, pages: {} });
  for (const member of new Set(pages.map((page) => page.member))) {
    const opened = await openProfile(name, member, `${args.campaign ?? 'large'}-${args.out ?? 'pages'}`);
    if (member) out.unlock[member] = opened.timings.unlock;
    for (const page of pages.filter((entry) => entry.member === member)) {
      const visits = { first: [], again: [] };
      for (let run = 0; run < RUNS; run++) {
        visits.first.push(await visit(opened, page.path, true));
        visits.again.push(await visit(opened, page.path, false));
      }
      const { files, path, status, lcpWhat } = visits.first.at(-1);
      out.pages[page.id] = { path: page.path.replace(campaign.publicId, '<id>'), landed: path === page.path, status, lcpWhat, errors: [...new Set([...visits.first, ...visits.again].flatMap((run) => run.errors))], first: summary(visits.first), again: summary(visits.again), files };
      const { first, again } = out.pages[page.id];
      console.log(`[perf] ${name} ${page.id}: ${status}${path === page.path ? '' : ` -> ${path}`} LCP ${Math.round(first.lcp.median)}/${Math.round(again.lcp.median)}, usable ${Math.round(first.usable.median)}/${Math.round(again.usable.median)} ms, CLS ${first.cls.median.toFixed(3)}, JS ${Math.round(first.js.median / 1024)} KB, API ${first.api.median} (${Math.round(first.apiBytes.median / 1024)} KB)`);
    }
    await opened.context.close();
  }
  writeResult(args.out ?? 'pages.json', result);
}
