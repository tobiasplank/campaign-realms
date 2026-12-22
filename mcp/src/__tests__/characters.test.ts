import { describe, expect, it } from 'vitest';
import { bonusOf, findOption, openSteps, optionLines, scoresOf } from '../tools/characters';
import { InputError } from '../input';
import { srd } from '../../../src/lib/rules/srd521/__tests__/fixtures';

describe('character drafts (plan MCP server, M3)', () => {
  it('finds SRD options by slug or name, nothing else', () => {
    expect(findOption(srd, 'class', 'wizard')).toBe('srd:class:wizard');
    expect(findOption(srd, 'class', 'Wizard')).toBe('srd:class:wizard');
    expect(findOption(srd, 'background', 'sage')).toBe('srd:background:sage');
    expect(findOption(srd, 'class', 'beholder')).toBeNull();
    expect(findOption(srd, 'species', 'wizard')).toBeNull();
  });

  it('lists options with reference, name and origin, narrowed by every word', () => {
    const lines = optionLines(srd, 'background', '', 'en');
    expect(lines.some((line) => line.startsWith('- srd:background:sage: Sage (SRD'))).toBe(true);
    expect(optionLines(srd, 'feat', 'magic initiate', 'en')).toHaveLength(1);
    expect(optionLines(srd, 'feat', 'magic nothing', 'en')).toEqual([]);
  });

  it('reads exactly six scores in range', () => {
    expect(scoresOf({ str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 }).int).toBe(15);
    expect(() => scoresOf({ str: 8, dex: 14, con: 13, int: 15, wis: 12 })).toThrow(InputError);
    expect(() => scoresOf({ str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 31 })).toThrow(InputError);
    expect(() => scoresOf({ str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10, luck: 3 })).toThrow(InputError);
  });

  it('accepts +2/+1 or +1/+1/+1 only', () => {
    expect(bonusOf({ int: 2, con: 1 })).toEqual({ int: 2, con: 1 });
    expect(bonusOf({ int: 1, con: 1, wis: 1 })).toEqual({ int: 1, con: 1, wis: 1 });
    expect(() => bonusOf({ int: 2, wis: 2 })).toThrow(InputError);
    expect(() => bonusOf({ int: 1 })).toThrow(InputError);
    expect(() => bonusOf({ int: 3 })).toThrow(InputError);
  });

  it('counts open picks once per slot and lists rule errors', () => {
    const steps = openSteps([
      { severity: 'incomplete', code: 'choice.pending', path: 'class:skills' },
      { severity: 'incomplete', code: 'choice.pending', path: 'class:skills' },
      { severity: 'incomplete', code: 'species.missing', path: 'species' },
      { severity: 'error', code: 'choice.invalid', path: 'feat' },
      { severity: 'warning', code: 'abilities.point-buy-unspent', path: 'abilities' },
    ]);
    expect(steps).toEqual({ pending: 2, errors: ['choice.invalid'] });
  });
});
