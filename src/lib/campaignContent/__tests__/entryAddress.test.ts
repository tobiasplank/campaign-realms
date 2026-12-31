/** Links to one entry of a campaign's content (redesign, stage 10) */
import { describe, expect, it } from 'vitest';
import { contentEntryPath, entryOf } from '../entryAddress';

const ID = '01890a5d-ac96-774b-bcce-b302099a8057';

describe('the address of an entry', () => {
  it('leads to the entry it was made for', () => {
    const path = contentEntryPath('abcdefghjk', ID);
    expect(path).toBe(`/campaigns/abcdefghjk/content?entry=${ID}`);
    expect(entryOf(new URL(path, 'http://localhost').search)).toBe(ID);
  });

  it('asks for nothing without an id', () => {
    for (const search of ['', '?entry=', '?entry=dagger', '?other=1']) expect(entryOf(search)).toBeNull();
  });
});
