import { describe, expect, it } from 'vitest';
import { de } from '../../../i18n/de';
import { en } from '../../../i18n/en';
import { isNight, lightAt, moonAt, nightAt, passingMs, sunAt } from '../dayLight';
import type { RestGain, RestGains } from '../gains';
import { resting } from '../openRest';
import { clockText, gainText, lengthText, restFor } from '../texts';

const nothing: RestGain = { hp: 0, dice: [], slots: 0, uses: [] };
const gains = (more: Partial<RestGains> = {}): RestGains => ({ v: 1, now: 7, max: 20, con: 2, short: nothing, long: nothing, ...more });
const german = (given: RestGains, minutes: number) => gainText(given, minutes, 'de', de.rests, de.characters.rolls);

describe('light of the day', () => {
  it('is untouched at noon and goes round over midnight', () => {
    expect(lightAt(12)).toBe('rgb(255 255 255)');
    expect(lightAt(0)).toBe(lightAt(24));
    expect(lightAt(26)).toBe(lightAt(2));
    expect(lightAt(-1)).toBe(lightAt(23));
  });
  it('shows stars by night only, and at every hour the sun or the moon', () => {
    expect([nightAt(12), nightAt(0)]).toEqual([0, 1]);
    expect([isNight(12), isNight(23)]).toEqual([false, true]);
    for (let hours = 0; hours < 24; hours += 0.25) {
      const shown = [sunAt(hours), moonAt(hours)];
      expect(Math.max(...shown.map((one) => one.shown)), `${hours}`).toBeGreaterThan(0);
      for (const { x, y, shown: seen } of shown) {
        expect(seen).toBeGreaterThanOrEqual(0);
        expect(seen).toBeLessThanOrEqual(1);
        expect(x >= 0 && x <= 100 && y >= 0 && y <= 100).toBe(true);
      }
    }
  });
  it('passes faster for an hour than for a night, never longer than 4 seconds', () => {
    expect([60, 480, 1440].map(passingMs)).toEqual([1500, 4000, 4000]);
  });
});

describe('words of a rest', () => {
  it('name times and lengths in the reader’s language', () => {
    expect([0, 270, 1439].map(clockText)).toEqual(['0:00', '4:30', '23:59']);
    expect(lengthText(90, 'de')).toBe('1 Stunde und 30 Minuten');
    expect(lengthText(480, 'en')).toBe('8 hours');
    expect(lengthText(0, 'de')).toBe('0 Minuten');
  });
  it('tell apart what a short and a long rest bring', () => {
    const wounded = gains({ short: { ...nothing, dice: [{ die: 8, count: 3 }] }, long: { hp: 13, dice: [{ die: 8, count: 1 }], slots: 3, uses: [{ en: 'Wand', de: 'Stab' }] } });
    expect(german(wounded, 60)).toContain(`3`);
    expect(german(wounded, 60)).toContain('W8 + 2');
    const long = german(wounded, 480);
    for (const part of ['13', '3\u00a0Zauberplätze', 'Stab']) expect(long).toContain(part);
    expect(long).not.toMatch(/[{}]/);
    expect(gainText(wounded, 480, 'en', en.rests, en.characters.rolls)).toContain('Wand');
  });
  it('give someone without hit points no rest, and say so', () => {
    expect(restFor(gains({ down: true }), 480)).toBeNull();
    expect(german(gains({ down: true }), 480)).toBe(de.rests.gains.down);
    expect(german(gains(), 60)).toBe(de.rests.gains.nothing);
  });
  it('name the trance only where the others still rest short', () => {
    expect(restFor(gains({ trance: true }), 240)).toBe('long');
    expect(restFor(gains(), 240)).toBe('short');
    expect(german(gains({ trance: true }), 240)).toContain(de.rests.gains.trance);
    expect(german(gains({ trance: true }), 480)).not.toContain(de.rests.gains.trance);
  });
});

it('counts everyone as resting but those left out', () => {
  const one = (characterId: string, place: 'waiting' | 'ready' | 'added' | 'out') => ({ characterId, place, gains: null, taken: false });
  expect(resting({ characters: [one('a', 'waiting'), one('b', 'out'), one('c', 'added')] }).map(({ characterId }) => characterId)).toEqual(['a', 'c']);
});
