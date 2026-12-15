/** Field names of schema problems shown to users (audit fix plan WP-10). */
import { describe, expect, it } from 'vitest';
import { problemFields } from '../schema';

describe('problemFields', () => {
  it('names each field once and leaves the English problem text out', () => {
    const problems = ['data.speed.walk: not an integer in 0..1000', 'data.name: missing language de', 'data.name: not a localized text'];
    expect(problemFields(problems)).toBe('data.speed.walk, data.name');
  });

  it('stops after the limit', () => {
    expect(problemFields(['a: x', 'b: x', 'c: x'], 2)).toBe('a, b');
  });
});
