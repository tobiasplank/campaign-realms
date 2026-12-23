/**
 * The browser for the measuring scripts (plan 20261221_plan_next_stage/04,
 * phases P1 and P2): device profiles and signed-in members. PERF_PLAYWRIGHT
 * names the folder playwright-core is installed in, PERF_CHROME the browser;
 * both stay outside the repository. Pages come through proxy.mjs.
 */
import { createHash, X509Certificate } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { loopback, mailOf, need, OUT } from './common.mjs';

const { chromium } = createRequire(join(need('PERF_PLAYWRIGHT'), 'package.json'))('playwright-core');
export const FRONT = loopback('PERF_FRONT', process.env.PERF_FRONT ?? 'https://localhost:4340');
const PASSWORD = need('PERF_PASSWORD');
const VAULT = need('PERF_VAULT');

/** Slow 4G as Lighthouse uses it; the processor is slowed down against this device */
const SLOW_4G = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };
export const PROFILES = {
  desktop: { viewport: { width: 1440, height: 900 }, cpu: 1, network: null },
  middle: { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, cpu: 4, network: SLOW_4G },
  weak: { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, cpu: 6, network: SLOW_4G },
};

/** Opens a browser with its own folder and, for a member, signs in and unlocks the keys; `timings.unlock` is the time from the vault password to the next page */
export async function openProfile(name, member, tag) {
  const profile = PROFILES[name];
  const folder = join(OUT, 'browser', `${name}-${member ?? 'guest'}-${tag}`);
  rmSync(folder, { recursive: true, force: true });
  const spki = createHash('sha256').update(new X509Certificate(readFileSync(join(OUT, 'proxy-cert.pem'))).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
  const context = await chromium.launchPersistentContext(folder, {
    executablePath: need('PERF_CHROME'), headless: true, viewport: profile.viewport, isMobile: profile.isMobile ?? false, hasTouch: profile.hasTouch ?? false, locale: 'de-DE',
    // The certificate of proxy.mjs counts as valid; otherwise the browser would keep nothing in its cache
    args: ['--no-sandbox', `--ignore-certificate-errors-spki-list=${spki}`],
  });
  const timings = {};
  if (member) {
    const page = await context.newPage();
    await page.goto(`${FRONT}/login?redirect=/dashboard`);
    await page.fill('input[name=identifier]', mailOf(member));
    await page.fill('input[name=password]', PASSWORD);
    await page.click('button[type=submit]');
    await page.waitForURL(/unlock/, { timeout: 30_000 });
    const field = page.locator('input[type=password]').first();
    await field.waitFor();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
    await field.fill(VAULT);
    const started = Date.now();
    await field.press('Enter');
    await page.waitForURL(/\/dashboard/, { timeout: 60_000, waitUntil: 'commit' });
    timings.unlock = Date.now() - started;
    await page.waitForLoadState('load');
    await page.close();
  }
  return { context, profile, timings };
}
