import { describe, expect, it } from 'vitest';
import { emptyPlayState } from '../../../../lib/play/state';
import type { StoredSection } from '../../../../lib/characters/wire';
import { isUnread, playStateOf } from '../vital';

const section: StoredSection = { envelope: { v: 1, keyVersion: 1, revision: 3, iv: '', ct: '', sig: '' }, wrappedKey: null };
const hurt = { ...emptyPlayState(), damage: 10 };

describe('the play state behind the hit points', () => {
  it('is the opened one', () => {
    expect(playStateOf({ id: 'a', sections: { state: section } }, hurt, ['a'])).toBe(hurt);
  });

  it('never takes a missing part for unhurt', () => {
    expect(playStateOf({ id: 'a', sections: {} }, undefined, [])).toBeNull();
    expect(playStateOf({ id: 'a', sections: { state: section } }, undefined, ['a'])).toBeNull();
  });

  it('is empty for a character nobody has played', () => {
    expect(playStateOf({ id: 'a', sections: {} }, undefined, ['a'])).toEqual(emptyPlayState());
  });
});

describe('what could not be read', () => {
  it('names closed parts, not those that were never shared', () => {
    expect(isUnread({ id: 'a', sections: { sheet: section, state: section } }, true, null)).toBe(true);
    expect(isUnread({ id: 'a', sections: { sheet: section } }, false, null)).toBe(true);
    expect(isUnread({ id: 'a', sections: { sheet: section } }, true, null)).toBe(false);
    expect(isUnread({ id: 'a', sections: {} }, false, null)).toBe(false);
    expect(isUnread({ id: 'a', sections: { sheet: section, state: section } }, true, hurt)).toBe(false);
  });
});
