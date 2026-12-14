/** Shared input checks (audit fix plan WP-11). */
import { describe, expect, it } from 'vitest';
import { BASE64, escapeLike, hasOnly, isInt, isObject, isOneOf, isText, isUuid } from '../validate';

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
