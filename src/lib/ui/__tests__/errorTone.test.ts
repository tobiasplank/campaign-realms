/** What the server refuses for a reason the member can act on is no bug (Toaster.astro offers a report only on red) */
import { describe, expect, it } from 'vitest';
import { ContentRequestError } from '../../campaignContent/client';
import { CharacterApiError } from '../../characters/client';
import { errorTone, ServerMessageError, statusTone } from '../serverMessage';

describe('errorTone', () => {
  it('warns when the storage is full, somebody was faster, the right is missing or it was too often', () => {
    expect([403, 409, 413, 429].map((status) => errorTone(new ServerMessageError('Der Speicher ist voll.', status)))).toEqual(['warning', 'warning', 'warning', 'warning']);
    expect([errorTone(new ContentRequestError(413, 'Der Speicher ist voll.')), errorTone(new CharacterApiError(409, 'Jemand war schneller.'))]).toEqual(['warning', 'warning']);
  });

  it('stays an error for everything nobody expects', () => {
    expect([400, 401, 412, 500, 503].map(statusTone)).toEqual(['danger', 'danger', 'danger', 'danger', 'danger']);
    // Without a text of the server the view shows its own, which only says that it failed
    expect([new ContentRequestError(413, ''), new ServerMessageError('ohne Status'), new TypeError('offline'), null, 'text'].map(errorTone)).toEqual(['danger', 'danger', 'danger', 'danger', 'danger']);
  });
});
