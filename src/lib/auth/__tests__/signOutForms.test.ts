import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const done: string[] = [];
let clear: () => Promise<void> = async () => void done.push('keys');
vi.mock('../../campaign/menuUseStore', () => ({ endMenuUse: () => done.push('counts') }));
vi.mock('../../crypto/identitySession', () => ({ clearIdentitySession: () => clear() }));
const { watchSignOut } = await import('../signOutForms');

type Submit = (event: { preventDefault: () => void }) => void;
function page() {
  const listeners: Submit[] = [];
  const form = { dataset: {} as Record<string, string>, addEventListener: (_: string, listener: Submit) => listeners.push(listener), submit: () => done.push('request') };
  vi.stubGlobal('document', { querySelectorAll: () => [form] });
  return { listeners, press: () => listeners.forEach((listener) => listener({ preventDefault: () => done.push('held') })) };
}
beforeEach(() => {
  done.length = 0;
  clear = async () => void done.push('keys');
});
afterEach(() => vi.unstubAllGlobals());
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('signing out', () => {
  it('forgets counts and keys before the request leaves, once', async () => {
    const { press } = page();
    watchSignOut();
    watchSignOut();
    press();
    press();
    await settled();
    expect(done).toEqual(['held', 'counts', 'keys', 'held', 'request']);
    // The request failed and the page came back
    press();
    await settled();
    expect(done.slice(5)).toEqual(['held', 'counts', 'keys', 'request']);
  });

  it('signs out as well when the browser refuses its storage', async () => {
    const { press } = page();
    clear = async () => Promise.reject(new Error('blocked'));
    watchSignOut();
    const refused = vi.fn();
    process.once('unhandledRejection', refused);
    press();
    await settled();
    expect(done).toEqual(['held', 'counts', 'request']);
    expect(refused).not.toHaveBeenCalled();
  });

  it('is what every sign-out button does', () => {
    const src = join(import.meta.dirname, '../../..');
    /** The route itself, the guards that let it through, the function above, the button for all devices, which asks first and forgets the keys itself, the dialog that deletes the account and leaves the same way, and the page of a closed browser, which leaves as after any other end */
    const others = ['components/settings/AccountClosingDialog.tsx', 'components/settings/SignOutEverywhere.tsx', 'middleware.ts', 'lib/auth/mfaGate.ts', 'lib/auth/signOutForms.ts', 'lib/auth/closedBrowser.ts', 'pages/api/auth/logout.ts'];
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((file) => /\.(astro|tsx?)$/.test(file) && !file.includes('__tests__') && !others.includes(file));
    const buttons = files.map((file) => ({ file, text: readFileSync(join(src, file), 'utf8') })).filter(({ text }) => text.includes('auth/logout'));
    expect(buttons.length).toBeGreaterThanOrEqual(3);
    // Each is a plain form, and its own part watches it, account menus with everything else they do
    expect(readFileSync(join(src, 'lib/ui/accountActions.ts'), 'utf8')).toMatch(/export function startAccountActions\(\): void \{\n {2}watchSignOut\(\);/);
    for (const { file, text } of buttons) {
      expect([file, text.split('auth/logout').length - 1]).toEqual([file, text.split('<form action="/api/auth/logout" method="POST"').length - 1]);
      expect([file, /(watchSignOut|startAccountActions)\(\);/.test(text)]).toEqual([file, true]);
    }
  });
});
