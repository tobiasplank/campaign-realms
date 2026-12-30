import { describe, expect, it } from 'vitest';
import { ADMIN_AREAS, ADMIN_TABS, adminAreaOf, adminTabOf } from '../areas';

describe('sections of the admin area', () => {
  it('puts every tab into exactly one of at most six sections', () => {
    expect(ADMIN_AREAS.length).toBeLessThanOrEqual(6);
    expect(ADMIN_AREAS.flatMap((area) => area.tabs).sort()).toEqual([...ADMIN_TABS].sort());
    for (const tab of ADMIN_TABS) expect(adminAreaOf(tab).tabs).toContain(tab);
  });

  it('reads only known tabs from the address', () => {
    expect(adminTabOf('limits')).toBe('limits');
    expect(adminTabOf('nope')).toBeNull();
    expect(adminTabOf(null)).toBeNull();
  });
});
