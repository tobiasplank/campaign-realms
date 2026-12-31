/** The contents of a legal page mark what one reads */
import { describe, expect, it } from 'vitest';
import { partInView } from '../partInView';

const parts = [{ id: 'one', top: -900 }, { id: 'recipients', top: 24 }, { id: 'rights', top: 180 }, { id: 'end', top: 700 }];
const view = { height: 900, ended: false, chosen: null };

describe('partInView', () => {
  it('marks the last heading that passed the upper third', () => {
    expect(partInView(parts, view)).toBe('rights');
    expect(partInView(parts, { ...view, ended: true })).toBe('end');
    expect(partInView([{ id: 'one', top: 500 }], view)).toBe('one');
    expect(partInView([], view)).toBeNull();
  });

  it('marks a chosen short part instead of the next one, also at the end of the page', () => {
    expect(partInView(parts, { ...view, chosen: 'recipients' })).toBe('recipients');
    expect(partInView(parts, { ...view, ended: true, chosen: 'rights' })).toBe('rights');
    expect(partInView(parts, { ...view, chosen: 'elsewhere' })).toBe('rights');
  });
});
