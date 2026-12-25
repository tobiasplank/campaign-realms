import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storage = () => {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value), removeItem: (key: string) => void values.delete(key) };
};

/** A page of its own: the module remembers a deletion until the page loads again */
async function page() {
  vi.resetModules();
  const listeners: Record<string, (event: unknown) => void> = {};
  vi.stubGlobal('window', { addEventListener: (type: string, listener: (event: unknown) => void) => void (listeners[type] = listener) });
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  const store = await import('../menuUseStore');
  store.followMenuUse();
  sessionStorage.setItem(store.MENU_VISIT_KEY, 'visit');
  return { ...store, send: (type: string, event: unknown) => listeners[type](event) };
}

describe('counts deleted elsewhere', () => {
  let tab: Awaited<ReturnType<typeof page>>;
  beforeEach(async () => {
    tab = await page();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('stops counting and drops the visit when another tab deletes them', () => {
    tab.send('storage', { key: tab.MENU_USE_KEY, newValue: '{}' });
    tab.send('storage', { key: 'other', newValue: null });
    expect(tab.menuUseForgotten()).toBe(false);
    tab.send('storage', { key: tab.MENU_USE_KEY, newValue: null });
    expect(tab.menuUseForgotten()).toBe(true);
    expect(sessionStorage.getItem(tab.MENU_VISIT_KEY)).toBeNull();
  });

  it('notices a deletion missed in the browser history', () => {
    localStorage.setItem(tab.MENU_USE_KEY, '{}');
    tab.send('pageshow', { persisted: true });
    expect(tab.menuUseForgotten()).toBe(false);
    localStorage.removeItem(tab.MENU_USE_KEY);
    tab.send('pageshow', { persisted: false });
    expect(tab.menuUseForgotten()).toBe(false);
    tab.send('pageshow', { persisted: true });
    expect(tab.menuUseForgotten()).toBe(true);
  });

  it('counts nothing between signing out and unlocking again, also on pages loaded meanwhile', () => {
    tab.endMenuUse();
    expect(sessionStorage.getItem(tab.MENU_VISIT_KEY)).toBeNull();
    expect(tab.menuUseForgotten()).toBe(true);
    tab.resumeMenuUse();
    expect(tab.menuUseForgotten()).toBe(false);
    localStorage.setItem(tab.MENU_USE_KEY, '{}');
    tab.resumeMenuUse();
    expect(localStorage.getItem(tab.MENU_USE_KEY)).toBe('{}');
  });

  it('drops the visit of a page that loaded while another tab signed out', () => {
    tab.followMenuUse();
    expect(sessionStorage.getItem(tab.MENU_VISIT_KEY)).toBe('visit');
    localStorage.setItem(tab.MENU_USE_KEY, '');
    tab.followMenuUse();
    expect(sessionStorage.getItem(tab.MENU_VISIT_KEY)).toBeNull();
  });

  it('tells other tabs even when nothing was counted yet', () => {
    const set = vi.spyOn(localStorage, 'setItem');
    tab.forgetMenuUse();
    expect(set).toHaveBeenCalledWith(tab.MENU_USE_KEY, '');
    expect(localStorage.getItem(tab.MENU_USE_KEY)).toBeNull();
    expect(sessionStorage.getItem(tab.MENU_VISIT_KEY)).toBeNull();
  });
});
