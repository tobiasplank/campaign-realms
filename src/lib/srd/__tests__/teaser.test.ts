import { describe, expect, it } from 'vitest';
import { teaser } from '../teaser';

describe('teaser', () => {
  it('takes the line in italics an entry opens with', () => {
    expect(teaser('*Hold the Bridge* Wardens who guard the bridge stand firm.')).toBe('Hold the Bridge');
  });

  it('names the benefits of an entry that lists several', () => {
    expect(teaser('Du erhältst folgende Vorzüge:\n\n**Erster:** Eins.\n\n**Zweiter Vorzug:** Zwei.')).toBe('Erster · Zweiter Vorzug');
  });

  it('takes the first sentence otherwise, also with abbreviations and markdown', () => {
    expect(teaser('Du kennst *Licht*. Außerdem mehr.\n\n**Kann wiederholt werden:** Ja.')).toBe('Du kennst Licht.');
    expect(teaser('Du trägst z. B. Leder und gehst 1.5 m. Danach ruhst du.')).toBe('Du trägst z. B. Leder und gehst 1.5 m.');
    expect(teaser('')).toBe('');
  });
});
