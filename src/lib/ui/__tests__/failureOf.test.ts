/** What the server refuses for a reason the member can act on is no bug (Toaster.astro offers a report only on red) */
import { describe, expect, it } from 'vitest';
import { InventoryError } from '../../campaign/inventoryStore';
import { TradeError } from '../../campaign/trades';
import { ContentRequestError } from '../../campaignContent/client';
import { CharacterApiError } from '../../characters/client';
import { failureOf, ServerMessageError, statusTone } from '../serverMessage';

const FALLBACK = 'Das hat nicht geklappt.';
const failed = { text: FALLBACK, tone: 'danger' };

describe('failureOf', () => {
  it('warns when the storage is full, somebody was faster, the right is missing or it was too often', () => {
    for (const status of [403, 409, 413, 429]) expect(failureOf(new ServerMessageError('Der Speicher ist voll.', status), FALLBACK)).toEqual({ text: 'Der Speicher ist voll.', tone: 'warning' });
    expect([400, 401, 412, 500, 503].map(statusTone)).toEqual(['danger', 'danger', 'danger', 'danger', 'danger']);
    expect(failureOf(new ServerMessageError('ohne Status'), FALLBACK)).toEqual({ text: 'ohne Status', tone: 'danger' });
  });

  it('stays an error whenever the view shows its own sentence', () => {
    // Texts of the browser for us, not for members: the view says only that it failed
    for (const err of [new TradeError(403, 'forbidden'), new InventoryError(409, 'dm-key-missing'), new InventoryError(409, 'no-key'), new ContentRequestError(413, 'full'), new TypeError('offline'), null, 'text']) expect(failureOf(err, FALLBACK)).toEqual(failed);
    expect(failureOf(new ServerMessageError('', 409), FALLBACK)).toEqual(failed);
    expect(failureOf(new ContentRequestError(413, ''), FALLBACK, true)).toEqual(failed);
  });

  it('takes the text of another class where the view knows it is the server\'s', () => {
    expect(failureOf(new ContentRequestError(413, 'Der Speicher ist voll.'), FALLBACK, true)).toEqual({ text: 'Der Speicher ist voll.', tone: 'warning' });
    expect(failureOf(new CharacterApiError(409, 'Jemand war schneller.'), FALLBACK, true).tone).toBe('warning');
    expect(failureOf(new CharacterApiError(409, 'Jemand war schneller.'), FALLBACK, false)).toEqual(failed);
  });
});
