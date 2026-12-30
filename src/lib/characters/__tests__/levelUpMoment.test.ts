import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeBuild, ref, srd } from '../../rules/srd521/__tests__/fixtures';
import { levelUpNews, levelUpUnseen, markLevelUpSeen } from '../levelUpMoment';

const rogue = (level: number, patch = {}) => makeBuild({ class: ref('class', 'rogue'), level, ...patch });

afterEach(() => vi.unstubAllGlobals());

describe('levelUpNews', () => {
  it('names what level 5 brings a Rogue', () => {
    const news = levelUpNews(rogue(4), 5, srd);
    expect(news.features.map((feature) => feature.key)).toEqual(['cunning-strike', 'uncanny-dodge']);
    expect(news.dice).toEqual([{ name: expect.objectContaining({ en: 'Sneak Attack' }) as unknown, dice: '3d6' }]);
    expect(news.proficiency).toBe(3);
  });

  it('collects several levels reached at once', () => {
    const news = levelUpNews(rogue(2), 5, srd);
    expect(news.features.length).toBeGreaterThan(2);
    expect(news.proficiency).toBe(3);
  });

  it('names nothing of a class while several could grow', () => {
    const build = rogue(4, { multiclass: [{ class: ref('class', 'fighter'), level: 1 }] });
    expect(levelUpNews(build, 5, srd)).toEqual({ features: [], dice: [], proficiency: 3 });
  });

  it('has no new bonus where it stays', () => {
    expect(levelUpNews(rogue(5), 6, srd).proficiency).toBeNull();
  });
});

describe('the celebration of a level', () => {
  it('comes once per level and character', () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) } });
    expect(levelUpUnseen('a', 5)).toBe(true);
    markLevelUpSeen('a', 5);
    expect(levelUpUnseen('a', 5)).toBe(false);
    expect(levelUpUnseen('a', 6)).toBe(true);
    expect(levelUpUnseen('b', 5)).toBe(true);
  });

  it('stays away where nothing can be remembered', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('window', { localStorage: { getItem: blocked, setItem: blocked } });
    expect(levelUpUnseen('a', 5)).toBe(false);
    expect(() => markLevelUpSeen('a', 5)).not.toThrow();
  });
});
