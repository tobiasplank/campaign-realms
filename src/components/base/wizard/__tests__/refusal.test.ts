/** What keeps a step of a wizard from being passed */
import { describe, expect, it } from 'vitest';
import { refusalOf } from '../useWizard';

describe('refusalOf', () => {
  it('names what blocks the step before what it still asks for', () => {
    expect(refusalOf({ blocked: 'Not enough', validate: () => 'Choose someone' }, {})).toBe('Not enough');
    expect(refusalOf({ blocked: null, validate: () => 'Choose someone' }, {})).toBe('Choose someone');
    expect(refusalOf({ blocked: null, validate: () => null }, {})).toBeNull();
    expect(refusalOf({}, {})).toBeNull();
  });
});
