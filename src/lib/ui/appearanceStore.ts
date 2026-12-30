/**
 * The appearance as the settings change it: it applies at once, stays in this
 * browser and goes to the account (src/lib/appearance.ts, api/user/appearance.ts).
 */
import { apiFetch } from '../api/request';
import { APPEARANCE_COOKIE_MAX_AGE, APPEARANCE_FIELDS, normalizeAppearance, type AppearanceKey, type AppearanceSettings } from '../appearance';
import { ownTabIcon } from '../brand/colors';
import { ownThemeCss, themeColors } from '../themeColors';

const SYNC_DELAY_MS = 300;

/** The attributes of <html> are what counts here (from the server, then from this browser) */
export function currentAppearance(): AppearanceSettings {
  return normalizeAppearance(Object.fromEntries(Object.entries(APPEARANCE_FIELDS).map(([key, { attribute }]) => [key, document.documentElement.getAttribute(attribute)])));
}

/** The style and the tab's symbol the server puts into a page with own colors (BaseDocument.astro) */
function paintOwn({ ownBase, ownMain, ownAccent }: AppearanceSettings): void {
  const own = { ground: ownBase, main: ownMain, accent: ownAccent };
  let style = document.getElementById('realm-own-theme');
  if (!style) {
    style = document.createElement('style');
    style.id = 'realm-own-theme';
    document.head.append(style);
  }
  style.textContent = ownThemeCss(own);
  document.querySelector('[data-tab-icon]')?.setAttribute('href', ownTabIcon(themeColors(own, 'dark').seal));
}

/** `onFailed`: the account did not take it, so it holds only in this browser */
export function appearanceStore(onFailed: () => void) {
  let timer: number | undefined;
  /** The last request; the next one waits for it, so the account keeps the newest state */
  let sending = Promise.resolve();

  async function sync() {
    try {
      const response = await apiFetch('/api/user/appearance', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(currentAppearance()) });
      if (!response.ok) throw new Error(`status ${response.status}`);
    } catch (err) {
      console.error('[appearance] Saving failed:', err instanceof Error ? err.message : 'unknown');
      onFailed();
    }
  }

  /** Sends at once what still waits, and answers when everything has been sent */
  function settle(): Promise<void> {
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timer = undefined;
      sending = sending.then(sync);
    }
    return sending;
  }

  function apply(changes: Partial<AppearanceSettings>): void {
    const next = { ...currentAppearance(), ...changes };
    // Before the theme changes, so that the page never stands without its colors
    if (next.theme === 'own') paintOwn(next);
    for (const key of Object.keys(changes) as AppearanceKey[]) {
      const { storageKey, attribute } = APPEARANCE_FIELDS[key];
      const value = String(next[key]);
      document.documentElement.setAttribute(attribute, value);
      localStorage.setItem(storageKey, value);
      document.cookie = `${storageKey}=${value}; path=/; max-age=${APPEARANCE_COOKIE_MAX_AGE}; SameSite=Lax`;
    }
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void settle(), SYNC_DELAY_MS);
  }

  return { apply, settle };
}
