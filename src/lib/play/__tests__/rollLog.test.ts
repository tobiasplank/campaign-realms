// Roll log on this device: clearing returns the rolls so undo can put them back (audit WP-18, F-A7-11)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRollLog, pushRoll, readRollLog, restoreRollLog } from '../rollLog';

const roll = (label: string) => ({ kind: 'dice' as const, source: '', label, formula: '1d20', mode: 'normal' as const, dice: [7], modifier: 0, total: 7 });

describe('roll log undo', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
    vi.stubGlobal('window', { dispatchEvent: () => true });
    vi.stubGlobal('CustomEvent', class { constructor(public type: string) {} });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('returns the cleared rolls and restores them below newer ones', () => {
    pushRoll('u1', roll('first'));
    pushRoll('u1', roll('second'));
    const cleared = clearRollLog('u1');
    expect(cleared.map((entry) => entry.label)).toEqual(['second', 'first']);
    expect(readRollLog('u1')).toEqual([]);
    pushRoll('u1', roll('after'));
    restoreRollLog('u1', cleared);
    expect(readRollLog('u1').map((entry) => entry.label)).toEqual(['after', 'second', 'first']);
    // Restoring twice adds nothing
    restoreRollLog('u1', cleared);
    expect(readRollLog('u1')).toHaveLength(3);
  });
});
