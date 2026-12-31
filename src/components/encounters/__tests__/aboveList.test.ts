/**
 * The wizard has a header of its own at the top of the page: neither the card
 * of the running fight nor the note about old lists may stand above it, and
 * both are back with the list.
 */
import { describe, expect, it } from 'vitest';
import { aboveList } from '../encounterPages';

const page = { view: 'list', running: true, wizard: false, stale: true } as const;

describe('what stands above the list of encounters', () => {
  it('keeps the top free while the wizard is open', () => {
    expect(aboveList({ ...page, wizard: true })).toEqual({ card: false, note: false, noteInWizard: true });
    expect(aboveList({ ...page, wizard: true, stale: false }).noteInWizard).toBe(false);
  });

  it('shows the running fight and the note again with the list', () => {
    expect(aboveList(page)).toEqual({ card: true, note: true, noteInWizard: false });
    expect(aboveList({ ...page, running: false }).card).toBe(false);
  });

  it('has no card on the page of the fight itself', () => {
    expect(aboveList({ ...page, view: 'fight' })).toEqual({ card: false, note: true, noteInWizard: false });
  });
});
