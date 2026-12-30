import { describe, expect, it } from 'vitest';
import { changedTexts, textsOf } from '../srdIndex';

describe('texts of an SRD entry a platform admin edits', () => {
  const original = { en: 'Noble', de: 'Adeliger' };

  it('stores nothing without a change', () => {
    expect(changedTexts({ en: 'Noble', de: 'Adeliger' }, original)).toBeNull();
    expect(changedTexts({ en: 'Noble', de: ' ' }, original)).toBeNull();
  });

  it('sends the English text along when only the German one changed, which the database asks for', () => {
    expect(changedTexts({ en: 'Noble', de: 'Edle' }, original)).toEqual({ en: 'Noble', de: 'Edle' });
    expect(changedTexts({ en: 'Lord', de: 'Adeliger' }, original)).toEqual({ en: 'Lord' });
  });

  it('shows the stored texts before the original ones', () => {
    expect(textsOf(original, { en: 'Lord' })).toEqual({ en: 'Lord', de: 'Adeliger' });
  });
});
