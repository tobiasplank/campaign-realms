/** What the server refuses for a reason the member can act on is no bug */
import { describe, expect, it } from 'vitest';
import { EncounterError, encounterErrorTone } from '../client';

describe('encounterErrorTone', () => {
  it('warns when the storage is full, somebody was faster or the right is missing', () => {
    expect([403, 409, 413, 429].map((status) => encounterErrorTone(new EncounterError(status, 'refused', 'Der Speicher ist voll.')))).toEqual(['warning', 'warning', 'warning', 'warning']);
  });

  it('stays an error for everything nobody expects', () => {
    expect([encounterErrorTone(new EncounterError(500, 'x', 'x')), encounterErrorTone(new EncounterError(400, 'x', 'x')), encounterErrorTone(new EncounterError(413, 'x')), encounterErrorTone(new TypeError('offline'))]).toEqual(['danger', 'danger', 'danger', 'danger']);
  });
});
