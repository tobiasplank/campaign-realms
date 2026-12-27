import { describe, expect, it } from 'vitest';
import { CharacterApiError } from '../../characters/client';
import { wasRefused } from '../refused';

describe('wasRefused', () => {
  it('is sure only when the server said no', () => {
    for (const status of [400, 403, 404, 409, 413, 429]) expect(wasRefused(new CharacterApiError(status, ''))).toBe(true);
    // Lost, late or unreadable answers: the write may be stored
    for (const status of [200, 408, 500, 503]) expect(wasRefused(new CharacterApiError(status, ''))).toBe(false);
    for (const err of [new TypeError('Failed to fetch'), null, { status: 404 }]) expect(wasRefused(err)).toBe(false);
  });
});
