import { describe, expect, it } from 'vitest';
import { EDITABLE_GRANTS } from '../../../../lib/campaignContent/grantDrafts';
import { GRANT_GROUPS } from '../GrantEditor';

describe('the chooser of mechanics', () => {
  it('offers every editable kind in exactly one group', () => {
    const offered = GRANT_GROUPS.flatMap(([, types]) => types);
    expect([...offered].sort()).toEqual([...EDITABLE_GRANTS].sort());
  });
});
