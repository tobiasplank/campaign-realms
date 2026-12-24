import { describe, expect, it } from 'vitest';
import { newDrawingHead, parseDrawingHead } from '../head';

describe('head of a drawing', () => {
  it('gives every drawing a key of its own', () => {
    const head = newDrawingHead();
    expect(parseDrawingHead(JSON.parse(JSON.stringify(head)))).toEqual(head);
    expect(newDrawingHead().key).not.toBe(head.key);
  });

  it.each([null, {}, { v: 2 }, { key: 'short' }, { key: `${'A'.repeat(44)}` }, { key: 5 }, { title: 'Cellar' }])('refuses a head with %j', (change) => {
    expect(parseDrawingHead(change && { ...newDrawingHead(), ...change, ...(Object.keys(change).length === 0 ? { key: undefined } : {}) })).toBeNull();
  });
});
