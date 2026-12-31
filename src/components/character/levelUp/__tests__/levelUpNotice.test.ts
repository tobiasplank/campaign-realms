import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { page } = vi.hoisted(() => ({ page: { current: null as ReturnType<typeof import('../../../play/__tests__/fakeReact').fakePage> | null } }));
vi.mock('react', async () => {
  const { fakePage } = await import('../../../play/__tests__/fakeReact');
  page.current = fakePage();
  return page.current.hooks;
});
vi.mock('../../../base/Later', () => ({ later: () => 'moment' }));

const { default: LevelUpNotice } = await import('../LevelUpNotice');
const { LEVEL_UP_EVENT } = await import('../../../../lib/characters/levelUpEvent');

type Props = Parameters<typeof LevelUpNotice>[0];
const stored = new Map<string, string>();
let listeners = new EventTarget();

/** Whether the celebration shows after a render */
function shows(patch: Partial<Props>): boolean {
  let shown: unknown = null;
  const props: Partial<Props> = { characterId: 'a', level: 5, earned: 'xp', waits: false, href: '/level-up', ...patch };
  page.current!.render(() => {
    shown = LevelUpNotice(props as Props);
  });
  return shown !== null;
}

beforeEach(() => {
  vi.useFakeTimers();
  stored.clear();
  listeners = new EventTarget();
  vi.stubGlobal('window', {
    addEventListener: listeners.addEventListener.bind(listeners),
    removeEventListener: listeners.removeEventListener.bind(listeners),
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) },
  });
  vi.stubGlobal('document', { querySelector: () => null, activeElement: null });
});
afterEach(() => {
  page.current!.reset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the celebration of a level', () => {
  it('comes by itself outside a fight', () => {
    expect(shows({})).toBe(true);
  });

  it('waits for the end of a fight', () => {
    expect(shows({ waits: true })).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect(shows({ waits: true })).toBe(false);
    expect(stored.size).toBe(0);
    expect(shows({ waits: false })).toBe(true);
  });

  it('comes during a fight when the button asks for it', () => {
    expect(shows({ waits: true })).toBe(false);
    listeners.dispatchEvent(new Event(LEVEL_UP_EVENT));
    expect(shows({ waits: true })).toBe(true);
  });

  it('waits while somebody stands in a field that opens a list', () => {
    const field = { matches: (selector: string) => selector.split(', ').includes('[role="combobox"]') };
    vi.stubGlobal('document', { querySelector: () => null, activeElement: field });
    expect(shows({})).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect(shows({})).toBe(false);
    vi.stubGlobal('document', { querySelector: () => null, activeElement: { matches: () => false } });
    vi.advanceTimersByTime(2000);
    expect(shows({})).toBe(true);
  });
});
