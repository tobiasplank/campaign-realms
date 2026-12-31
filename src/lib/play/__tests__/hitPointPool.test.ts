import { describe, expect, it, vi } from 'vitest';
import { emptyCompanionPlay } from '../companions';
import { characterPool, companionPool } from '../hitPointPool';
import { emptyPlayState, type PlayLimits } from '../state';

const limits: PlayLimits = { maxHp: 10, conModifier: 0, slots: [], pact: null, hitDice: [], uses: [], freeCasts: [] };

describe('hit points of a character for the window', () => {
  it('shows an outcome before it counts and stores it on apply', () => {
    const onChange = vi.fn();
    const pool = characterPool({ ...emptyPlayState(), tempHp: 3, tempMax: 3 }, limits, onChange);
    const hit = pool.after('damage', 5, false);
    expect(hit).toMatchObject({ hp: 8, temp: 0 });
    expect(onChange).not.toHaveBeenCalled();
    hit?.apply();
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ damage: 2, tempHp: 0 }));
  });

  it('changes nothing for no amount and for fewer temporary hit points', () => {
    const pool = characterPool({ ...emptyPlayState(), tempHp: 3, tempMax: 3 }, limits, vi.fn());
    expect(pool.after('damage', 0, false)).toBeNull();
    expect(pool.after('temp', 3, false)).toBeNull();
    expect(pool.after('temp', 4, false)).toMatchObject({ temp: 4 });
  });

  it('knows who is dying, never a stat block', () => {
    const down = { ...emptyPlayState(), damage: 10 };
    expect(characterPool(down, limits, vi.fn()).dying).toBe(true);
    expect(characterPool(down, limits, vi.fn(), true).dying).toBe(false);
  });
});

describe('hit points of a companion for the window', () => {
  it('takes temporary hit points first and stops at 0', () => {
    const onChange = vi.fn();
    const pool = companionPool({ ...emptyCompanionPlay(), tempHp: 2, tempMax: 2 }, 5, onChange);
    expect(pool.after('damage', 3, false)).toMatchObject({ hp: 4, temp: 0 });
    const fall = pool.after('damage', 99, false);
    expect(fall).toMatchObject({ hp: 0, temp: 0 });
    fall?.apply();
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('answers null where nothing changes', () => {
    const whole = companionPool({ ...emptyCompanionPlay(), tempHp: 2, tempMax: 2 }, 5, vi.fn());
    expect(whole.after('heal', 4, false)).toBeNull();
    expect(whole.after('temp', 2, false)).toBeNull();
    const fallen = companionPool({ ...emptyCompanionPlay(), damage: 5 }, 5, vi.fn());
    expect(fallen.dying).toBe(false);
    expect(fallen.after('damage', 4, false)).toBeNull();
    expect(fallen.after('heal', 9, false)).toMatchObject({ hp: 5 });
  });
});
