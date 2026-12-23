/**
 * How fast the interface answers (plan
 * documentation/20261221_plan_next_stage/04_audit_speed_and_structure.md,
 * phase P2): taps tabs and buttons and types into search fields on the pages
 * members use most, and notes the time from the input to the next picture as
 * the browser counts it for INP. Nothing is saved: only tabs, filters,
 * drawers and search fields are used.
 *
 * Run: node scripts/perf/interact.mjs [--profile=middle] [--runs=3] (after seed.mjs)
 */
/* global window, PerformanceObserver */
import { FRONT, openProfile, PROFILES } from './browser.mjs';
import { DM, median, readState, writeResult } from './common.mjs';

const option = (name, fallback) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const profile = option('profile', 'middle');
const runs = Number(option('runs', 3));
const { large } = readState();
const base = `/campaigns/${large.publicId}`;
const top = large.heroes.find((hero) => hero.level === 20);

const tabs = { name: 'tabs', tap: 'main [role=tab]', most: 8 };
const search = (word) => ({ name: 'search', type: 'main input[type=search]', word });
const PAGES = [
  { id: 'sheet-20', member: top.owner, path: `/characters/${top.publicId}`, steps: [tabs, search('feuer')] },
  { id: 'fight', member: DM, path: `${base}/fight`, steps: [{ name: 'combatants', tap: 'main .realm-stage button, main button[aria-expanded]', most: 5 }, tabs] },
  { id: 'fight-player', member: top.owner, path: `${base}/fight`, steps: [{ name: 'combatants', tap: 'main .realm-stage button, main button[aria-expanded]', most: 5 }, tabs] },
  { id: 'codex', member: DM, path: `${base}/codex`, steps: [search('artikel'), tabs] },
  { id: 'quests', member: DM, path: `${base}/quests`, steps: [search('auftrag'), tabs] },
  { id: 'catalog', member: DM, path: '/catalog', steps: [search('feuer'), tabs] },
  { id: 'content', member: DM, path: `${base}/content`, steps: [search('feuer'), tabs] },
  { id: 'dashboard', member: DM, path: base, steps: [{ name: 'menus', tap: 'main button[aria-haspopup], main button[aria-expanded]', most: 4 }] },
];

/** Every input the browser counted since the last call: longest time from input to picture */
const longest = (page) => page.evaluate(() => { const list = window.realmInputs ?? []; window.realmInputs = []; return list.length ? Math.max(...list) : null; });

const result = {};
const opened = new Map();
for (const { id, member, path, steps } of PAGES) {
  if (!opened.has(member)) opened.set(member, await openProfile(profile, member, 'interact'));
  const { context } = opened.get(member);
  const seen = {};
  for (let run = 0; run < runs; run++) {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await page.addInitScript(() => {
      window.realmInputs = [];
      new PerformanceObserver((entries) => { for (const entry of entries.getEntries()) if (entry.interactionId) window.realmInputs.push(entry.duration); }).observe({ type: 'event', durationThreshold: 16, buffered: true });
    });
    await page.goto(`${FRONT}${path}`);
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(3000);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: PROFILES[profile].cpu });
    for (const step of steps) {
      const found = page.locator(step.tap ?? step.type).filter({ visible: true });
      const count = step.tap ? Math.min(await found.count(), step.most) : Math.min(await found.count(), 1);
      for (let index = 0; index < count; index++) {
        await longest(page);
        try {
          if (step.tap) await found.nth(index).click({ timeout: 4000 });
          else { await found.first().click({ timeout: 4000 }); await page.waitForTimeout(500); await longest(page); await page.keyboard.type(step.word, { delay: 120 }); }
        } catch { continue; }
        await page.waitForTimeout(1200);
        const time = await longest(page);
        // Below 16 ms the browser reports nothing
        (seen[step.name] ??= []).push(time ?? 16);
        if (step.tap && step.name !== 'tabs') await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
      }
    }
    await page.close();
  }
  result[id] = Object.fromEntries(Object.entries(seen).map(([name, list]) => [name, { inputs: list.length, median: median(list), worst: Math.max(...list) }]));
  console.log(`[perf] ${profile} ${id}: ${Object.entries(result[id]).map(([name, value]) => `${name} ${value.median} ms (worst ${value.worst}, ${value.inputs} inputs)`).join('; ') || 'nothing found'}`);
}
for (const { context } of opened.values()) await context.close();
writeResult(`interact-${profile}.json`, result);
