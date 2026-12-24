/** Shared input checks (audit fix plan WP-11). */
import { describe, expect, it } from 'vitest';
import { clip, BASE64, escapeLike, hasOnly, isInt, isObject, isOneOf, isText, isUuid, objectWith, recordOf } from '../validate';

describe('validate', () => {
  it('accepts UUIDs in either case and rejects anything else', () => {
    expect(isUuid('01a240e4-26d7-79b3-b850-bfdd13a7bc1d')).toBe(true);
    expect(isUuid('01A240E4-26D7-79B3-B850-BFDD13A7BC1D')).toBe(true);
    expect(isUuid('01a240e4-26d7-79b3-b850-bfdd13a7bc1')).toBe(false);
    expect(isUuid(42)).toBe(false);
  });

  it('checks base64 padding and rejects empty strings', () => {
    expect(BASE64.test('AAAA')).toBe(true);
    expect(BASE64.test('AAA=')).toBe(true);
    expect(BASE64.test('')).toBe(false);
    expect(BASE64.test('AA=A')).toBe(false);
  });

  it('checks objects, integers, texts, keys and lists', () => {
    expect(isObject({})).toBe(true);
    expect(isObject(null)).toBe(false);
    expect(isObject([])).toBe(false);
    expect(isInt(3, 1, 5)).toBe(true);
    expect(isInt(3.5, 1, 5)).toBe(false);
    expect(isInt(6, 1, 5)).toBe(false);
    expect(isText('  a ', 5)).toBe(true);
    expect(isText('   ', 5)).toBe(false);
    expect(isText('abcdef', 5)).toBe(false);
    expect(hasOnly({ a: 1 }, ['a', 'b'])).toBe(true);
    expect(hasOnly({ a: 1, c: 2 }, ['a', 'b'])).toBe(false);
    expect(isOneOf(['x', 'y'] as const, 'x')).toBe(true);
    expect(isOneOf(['x', 'y'] as const, 'z')).toBe(false);
  });
});

describe('escapeLike', () => {
  it('escapes the LIKE wildcards and the escape character', () => {
    expect(escapeLike('a_b%c\\d')).toBe('a\\_b\\%c\\\\d');
    expect(escapeLike('plain')).toBe('plain');
  });
});

describe('objectWith', () => {
  it('keeps the listed keys the value holds', () => {
    expect(objectWith({ a: 1, b: 'x' }, ['a', 'b', 'c'])).toEqual({ a: 1, b: 'x' });
    const result = objectWith({ a: undefined }, ['a', 'b']);
    expect(result && 'a' in result).toBe(true);
    expect(result && 'b' in result).toBe(false);
  });

  it('rejects unknown keys instead of dropping them', () => {
    expect(objectWith({ a: 1, admin: true }, ['a'])).toBeNull();
  });

  it('rejects everything that is not a plain object', () => {
    for (const value of [null, undefined, 1, 'a', true, [], [1]]) expect(objectWith(value, ['a'])).toBeNull();
  });

  it('never takes keys from the prototype chain', () => {
    const inherited = Object.create({ a: 1 }) as object;
    expect(objectWith(inherited, ['a'])).toEqual({});
  });
});

describe('recordOf', () => {
  it('copies the own fields of a typed value', () => {
    const source = { a: 1, nested: { b: 2 } };
    const record = recordOf(source);
    expect(record).toEqual(source);
    expect(record).not.toBe(source);
    expect(record.nested).toBe(source.nested);
  });
});

describe('clip', () => {
  it('trims, cuts and never ends in whitespace', () => {
    expect(clip('  Old key  ', 120)).toBe('Old key');
    expect(clip('Old key', 4)).toBe('Old');
  });

  it('never leaves half of a character that takes two places', () => {
    const dragon = '\u{1F409}';
    expect(clip(`abc${dragon}`, 4)).toBe('abc');
    expect(clip(`abc${dragon}`, 5)).toBe(`abc${dragon}`);
    expect(clip(`abc ${dragon}`, 5)).toBe('abc');
  });
});
