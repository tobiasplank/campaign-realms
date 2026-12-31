import { afterEach, describe, expect, it, vi } from 'vitest';
import { whenBack } from '../whenBack';

/** An element that only the given simple selector names */
const field = (named: string) => ({ matches: (selector: string) => selector.split(', ').includes(named) });

afterEach(() => vi.unstubAllGlobals());

describe('whenBack', () => {
  const asks = (activeElement: unknown) => {
    vi.stubGlobal('document', { visibilityState: 'visible', activeElement, querySelector: () => null, addEventListener: () => {}, removeEventListener: () => {} });
    const look = vi.fn(async () => true);
    whenBack(look).ask();
    return look.mock.calls.length;
  };

  it('asks where nobody fills in anything, and waits while somebody types or stands in a field that opens a list', () => {
    expect(asks(null)).toBe(1);
    expect(asks(field('textarea'))).toBe(0);
    expect(asks(field('[role="combobox"]'))).toBe(0);
  });
});
